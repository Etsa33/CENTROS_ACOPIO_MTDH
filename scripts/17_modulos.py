"""Datos de los módulos del Sistema de Monitoreo Territorial de la Respuesta Institucional (MTDH).

Se corre después del 16. Entradas (carpeta de bases del día):
  - DGT/Centros de Acopios VF.xlsx: responsables de los centros de acopio (solo el nombre).
  - DGI/Matriz_Movilización_retiro_y_entrega_ FEDEX.xlsx: responsables de direcciones provinciales y bodegas (solo el nombre).
  - SNGR/SitRep_No_*.pdf: tabla «Detalle de afectaciones por provincias».
  - Sistema/Planificacion_ENOS_*.xlsx: stock comprometido.
  - Sistema/reporte-kits-disponibles-*.xlsx: hoja «Kits por provincia», columna G.
  - Sistema/analisis-enos-entregas-*.xlsx: hojas «Detalle» (entregas efectivas), «Resumen» y «Tipos de kit» (control).
Salidas:
  - data/puntos_entrega.geojson: se completa con cantón, parroquia y exposición a amenazas.
  - data/responsables.csv: id del punto y nombre. ARCHIVO APARTE: sin él, el mapa funciona y no muestra nombres.
    Nunca se leen ni se escriben teléfonos ni cédulas.
  - data/demanda_sitrep.csv, data/stock_comprometido.csv, data/stock_disponible.csv
  - data/entregas_efectivas.csv: una fila por entrega, sin sector, observación ni nombre de quien registró.
  - data/dpa_parroquias_centros.geojson: se agregan las parroquias de los cantones con stock comprometido o entregas.
  - ../01_auxiliares/Matriz_capacidad_institucional.xlsx: matriz unificada de centros, bodegas y direcciones (uso interno).

Uso (entorno geo):
  python -I scripts/17_modulos.py . <carpeta de bases> <inundaciones.shp> <movma_2011.shp> <ORGANIZACION_TERRITORIAL_PARROQUIAL.shp>
"""
import csv
import datetime as dt
import difflib
import importlib.util
import json
import re
import sys
import warnings
from pathlib import Path

import geopandas as gpd
import numpy as np
import pyproj
import shapely
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

warnings.simplefilter("ignore")
AQUI = Path(__file__).resolve().parent


def modulo(nombre):  # los scripts empiezan con número: no se pueden importar con «import»
    sp = importlib.util.spec_from_file_location("m" + nombre[:2], AQUI / f"{nombre}.py")
    m = importlib.util.module_from_spec(sp); sp.loader.exec_module(m); return m


def uno(carpeta, patron):
    f = [x for x in carpeta.rglob(patron) if not x.name.startswith("~$")]
    assert len(f) == 1, (patron, f); return f[0]


def escribir(ruta, filas):
    with open(ruta, "w", encoding="utf-8", newline="") as f:
        d = csv.DictWriter(f, list(filas[0])); d.writeheader(); d.writerows(filas)
    print(f"  {ruta.name}: {len(filas)} filas")


def nombre_propio(s):
    """Quita títulos, notas entre paréntesis y espacios; unifica mayúsculas."""
    s = re.sub(r"\(.*?\)", "", str(s or "")); s = re.sub(r"\b(Psci|Lcda|Lcdo|Ing|Dra?|Econ|Abg)\.\s*", "", s, flags=re.I)
    return " ".join(w.lower() if w.lower() in ("de", "del", "la", "los") and i else w.capitalize() for i, w in enumerate(s.split()))


def responsables_centros(xlsx, C, nrm):
    """Cruza cada centro del mapa con su fila del listado (provincia + ciudad + dirección)."""
    wb = load_workbook(xlsx, data_only=True); w, sg = wb["Hoja 1"], wb["SEGUIMIENTO"]
    cab = [w.cell(1, c).value for c in (1, 3, 5, 9)]
    assert cab[3].startswith("Nombres y apellidos") and sg.cell(1, 5).value.startswith("Persona responsable"), cab
    filas, pv = [], ""
    for i in range(2, w.max_row + 1):
        if not w.cell(i, 9).value: continue
        pv = w.cell(i, 1).value or pv
        a, b = nombre_propio(w.cell(i, 9).value), nombre_propio(sg.cell(i, 5).value)
        ta, tb = set(nrm(a).split()), set(nrm(b).split())
        # «SEGUIMIENTO» trae el nombre completo de la misma persona; si es otra persona, manda «Hoja 1»
        filas.append((i, nrm(pv), nrm(w.cell(i, 3).value), nrm(w.cell(i, 5).value), b if ta <= tb and len(tb) > len(ta) else a, "" if len(ta & tb) >= 2 else b))
    out, usadas = {}, set()
    for c in C:
        pts = lambda f: difflib.SequenceMatcher(None, nrm(c["direccion"]), f[3]).ratio() + (nrm(c["provincia_dpa"])[:5] == f[1][:5]) + .4 * (nrm(c["ciudad"])[:5] in f[2])
        f = max(filas, key=pts)
        assert nrm(c["provincia_dpa"])[:5] == f[1][:5], (c["ciudad"], f)
        usadas.add(f[0]); out[c["id"]] = f[4]
        if pts(f) < 1.6: print(f"  ! {c['id']} {c['ciudad']} ({c['direccion'][:40]}): su dirección no coincide con la fila {f[0]} del listado; se usa {f[4]}")
    for f in filas:
        if f[5]: print(f"  ! fila {f[0]} ({f[2]}): «Hoja 1» dice {f[4]} y «SEGUIMIENTO» dice {f[5]}")
    assert usadas == {f[0] for f in filas}, "filas del listado sin centro"
    return out


def sitrep(pdf, dpa):
    """Tabla 4 del SitRep: una fila por provincia. Se valida contra la fila «Total general»."""
    L = modulo("lector_pdf"); pags = L.texto(pdf)
    cab = " ".join(pags[0][:8]); n = re.search(r"SitRep\s+(\d+)", cab)[1]
    f, h = re.search(r"hasta el (\d{2}/\d{2}/\d{4}),\s*(\d{2}:\d{2})", " ".join(pags[0][:12])).groups()
    K = ["eventos", "fallecidas", "heridas", "impactadas", "afectadas", "damnificadas", "familias_afectadas", "familias_damnificadas", "viviendas_afectadas", "viviendas_destruidas"]
    pag = next(p for p in pags if any("Detalle de afectaciones por provincias" in x for x in p))
    filas, total = [], None
    for x in pag:
        x = re.sub("[⁠​]", "", x)
        m = re.match(r"\s*(\d{1,2})\s+([A-ZÁÉÍÓÚ][^\d|]+?)\s*(?:\|\s*)?(\d[\d.]*\s.*|\d[\d.]*\s*\|.*)$", x)
        if not m: continue
        v = [0 if t == "-" else int(t.replace(".", "")) for t in re.findall(r"(?<![\d,.])(?:\d[\d.]*(?!,)|-)(?![\d,])", m[3])[:10]]
        if len(v) < 10: continue
        if m[2].strip().startswith("Total"): total = dict(zip(K, v)); continue
        nom = {"Sto Domingo": "Santo Domingo", "Zamora": "Zamora Chinchipe", "Morona": "Morona Santiago"}.get(m[2].strip(), m[2].strip())
        c, pd = dpa(nom); filas.append(dict(sitrep=n, fecha_corte="-".join(reversed(f.split("/"))), hora_corte=h, cod_prov=c, provincia_dpa=pd, **dict(zip(K, v))))
    assert len(filas) == 24 and total, (len(filas), total)
    for k in K: assert sum(r[k] for r in filas) == total[k], (k, sum(r[k] for r in filas), total[k])
    for r in filas: assert r["impactadas"] == r["afectadas"] + r["damnificadas"], r
    print(f"SitRep {n}, corte {f} {h}: 24 provincias; sumas iguales al total: {total}")
    return filas


def entregas(xlsx, D, dpa, nrm):
    """Entregas efectivas. Las parroquias urbanas van a su cabecera; si la parroquia falta o no existe en la DPA 2026, la entrega queda a nivel de cantón."""
    wb = load_workbook(xlsx, data_only=True); w = wb["Detalle"]
    assert [w.cell(4, c).value for c in (1, 4, 6, 7, 8, 9, 12)] == ["Fecha entrega", "Parroquia", "Nro. kits", "Origen", "Tipos de kit", "Nro. familias", "Registrado el"]
    ALIAS = {"POZUL (SAN JUAN DE POZUL": "PÓZUL", "FEBRES CORDERO (LAS JUNTAS)": "FEBRES CORDERO"}
    SIN = {"TELEMBI", "ANCHAYACU", "SANTO DOMINGO DE ONZOLE"}  # parroquias rurales de Eloy Alfaro que ya no están en la DPA 2026
    TIPO = {"Vestimenta": "Vestimenta", "Alimentación": "Alimentación", "Vestimenta, Otro: Galones de agua": "Vestimenta y agua", "Otro: juguetes y bicicletas": "Juguetes y bicicletas"}
    out, vistos = [], {}
    for i in range(5, w.max_row + 1):
        f, pv, ca, pa, _, kits, ori, tip, fam = [w.cell(i, c).value for c in range(1, 10)]
        if not f: continue
        f, reg = str(f)[:10], str(w.cell(i, 12).value)[:10]; cp, pd = dpa(pv); cc = D.canton(cp, ca); assert cc, (pv, ca)
        pa = str(pa or "").strip(); cpar, npar = "", "Sin parroquia registrada"
        if pa.upper() in SIN: npar = "Sin equivalente en la DPA 2026"
        elif pa:
            p, o = D.parroquia(cc, ALIAS.get(pa, pa)); assert p, (pv, ca, pa); cpar, npar = p["DPA_PARROQ"], p["DPA_DESPAR"]
        k = (f, ca, pa, w.cell(i, 5).value, kits, fam, tip)
        if k in vistos: print(f"  ! posible entrega repetida: filas {vistos[k]} y {i} ({f}, {ca}, {kits} kits)")
        vistos[k] = i
        if not kits: print(f"  ! fila {i}: entrega sin kits ({f}, {ca}, {fam} familias)")
        if kits and fam and kits / fam >= 20: print(f"  ! fila {i}: {kits} kits para {fam} familia(s) ({f}, {ca})")
        out.append(dict(fecha=f, cod_prov=cp, provincia_dpa=pd, cod_canton=cc, canton_dpa=D.can[cc][0], cod_parroquia=cpar, parroquia_dpa=npar, origen=ori, tipo=TIPO.get(tip, "Varios tipos"),
                        kits=int(kits or 0), familias=int(fam or 0), dias_registro=(dt.date.fromisoformat(reg) - dt.date.fromisoformat(f)).days))
    r = {x[0].value: x[1].value for x in wb["Resumen"].iter_rows(min_row=4, max_row=8)}; n = lambda v: int(str(v).replace(".", ""))
    ctrl = [len(out), sum(e["kits"] for e in out), sum(e["familias"] for e in out), len({e["cod_prov"] for e in out}), len({e["cod_canton"] for e in out})]
    esp = [n(r[k]) for k in ("Entregas registradas", "Kits entregados", "Familias atendidas", "Provincias atendidas", "Cantones atendidos")]
    assert ctrl == esp, (ctrl, esp); print("  entregas, kits, familias, provincias, cantones:", ctrl); return out


def matriz(ruta, filas):
    wb = Workbook(); ws = wb.active; ws.title = "CAPACIDAD_INSTITUCIONAL"
    cols = [("N.º", "n", 6), ("ID", "id", 9), ("Tipo de punto", "tipo", 20), ("Nombre", "nombre", 38), ("Cód. provincia", "cod_prov", 10), ("Provincia", "provincia_dpa", 22), ("Cód. cantón", "cod_canton", 9),
            ("Cantón", "canton_dpa", 24), ("Cód. parroquia", "cod_parroquia", 11), ("Parroquia", "parroquia_dpa", 24), ("Dirección", "direccion", 52), ("Latitud", "lat", 12), ("Longitud", "lon", 12),
            ("Cómo llegar", "_ir", 14), ("Responsable", "responsable", 36), ("Días de atención", "dias_atencion", 30), ("Horario", "horario", 15), ("Exposición a inundaciones (200 m)", "exp_inund", 20),
            ("Exposición a movimientos en masa (200 m)", "exp_movma", 22)]
    ws["A1"] = "Capacidad institucional: centros de acopio, bodegas y direcciones provinciales"; ws["A1"].font = Font(name="Arial", size=14, bold=True, color="454193")
    ws["A2"] = "Fuente: MTDH, bases al 15/12/2026; DPA 2026 (MDG). Coordenadas WGS84. Uso interno: contiene nombres de responsables. «Sin dato»: la fuente no lo registra."; ws["A2"].font = Font(name="Arial", size=9, italic=True)
    b = Border(*[Side(style="thin", color="B9A9DA")] * 4)
    for j, (t, k, an) in enumerate(cols, 1):
        c = ws.cell(4, j, t); c.font = Font(name="Arial", size=10, bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor="454193"); c.border = b
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True); ws.column_dimensions[c.column_letter].width = an
        for i, f in enumerate(filas, 5):
            v = f.get(k) or ("Sin dato" if k in ("responsable", "dias_atencion", "horario") else f.get(k, ""))
            d = ws.cell(i, j, v); d.font = Font(name="Arial", size=10); d.border = b; d.alignment = Alignment(vertical="center", wrap_text=True)
            if k in ("lat", "lon"): d.number_format = "0.000000"
            if k == "_ir": d.value = "Cómo llegar"; d.hyperlink = f"https://www.google.com/maps/dir/?api=1&destination={f['lat']},{f['lon']}"; d.font = Font(name="Arial", size=10, color="0563C1", underline="single")
    ws.row_dimensions[4].height = 42; ws.freeze_panes = "E5"; ws.auto_filter.ref = f"A4:{ws.cell(4, len(cols)).column_letter}{4 + len(filas)}"
    wb.save(ruta); print(f"  {ruta.name}: {len(filas)} puntos")


def main(base, bases, shp_inu, shp_mov, shp_par):
    base, bases = Path(base).resolve(), Path(bases); data = base / "data"
    m13, m15 = modulo("13_transporte_planificacion"), modulo("15_exposicion_amenazas")
    nrm, D = m13.nrm, m13.DPA(shp_par)
    def dpa(nombre):
        c = D.provincia(nombre) or next((k for k, v in D.prov.items() if nrm(v).startswith(nrm(nombre) + " ")), None)
        assert c, nombre; return c, D.prov[c]

    # ---- 1. capacidad institucional
    gp = json.loads((data / "puntos_entrega.geojson").read_text(encoding="utf-8")); P = [f["properties"] for f in gp["features"]]
    xy = np.array([f["geometry"]["coordinates"] for f in gp["features"]])
    par = gpd.read_file(shp_par)
    pts = gpd.GeoDataFrame({"i": range(len(P))}, geometry=gpd.points_from_xy(xy[:, 0], xy[:, 1]), crs=4326).to_crs(par.crs)
    j = gpd.sjoin(pts, par, predicate="within").drop_duplicates("i").set_index("i")
    assert len(j) == len(P)
    utm = shapely.points(np.column_stack(pyproj.Transformer.from_crs(4326, 32717, always_xy=True).transform(xy[:, 0], xy[:, 1])))
    ei, em = (m15.exposicion(utm, *m15.leer(s, c)) for s, c in ((shp_inu, "sui"), (shp_mov, "movmasa")))
    for i, p in enumerate(P):
        r = j.loc[i]; assert r["DPA_PROVIN"] == p["cod_prov"], p
        p.update(cod_canton=r["DPA_CANTON"], canton_dpa=r["DPA_DESCAN"], cod_parroquia=r["DPA_PARROQ"], parroquia_dpa=r["DPA_DESPAR"], exp_inund=ei[i][1], exp_movma=em[i][1])
    (data / "puntos_entrega.geojson").write_text(json.dumps(gp, ensure_ascii=False), encoding="utf-8")

    gc = json.loads((data / "centros_acopio.geojson").read_text(encoding="utf-8"))
    C = [{**f["properties"], "lon": f["geometry"]["coordinates"][0], "lat": f["geometry"]["coordinates"][1]} for f in gc["features"]]
    print("Responsables de centros:"); R = responsables_centros(uno(bases, "Centros de Acopios*.xlsx"), C, nrm)
    w = load_workbook(uno(bases, "Matriz_Movili*.xlsx"), data_only=True)["Puntos focales y ubicaciones"]
    assert w.cell(6, 4).value == "Nombres y apellidos" and w.cell(32, 4).value == "Nombres y apellidos"
    for i in range(7, 30): R[f"DP-{dpa(w.cell(i, 2).value)[0]}"] = nombre_propio(w.cell(i, 4).value)
    for i in (33, 34): R["B-GYE" if "Guayaquil" in w.cell(i, 2).value else "B-UIO"] = nombre_propio(w.cell(i, 4).value)
    assert set(R) == {c["id"] for c in C} | {p["id"] for p in P}
    assert not any(re.search(r"\d", v) or not v for v in R.values()), "un nombre trae números o está vacío"
    escribir(data / "responsables.csv", [dict(id=k, responsable=v) for k, v in R.items()])
    U = [{**c, "tipo": "Centro de acopio", "nombre": f"Centro de acopio {c['ciudad']}"} for c in C]
    U += [{**p, "lon": float(x), "lat": float(y)} for p, (x, y) in sorted(zip(P, xy), key=lambda z: (z[0]["tipo"] != "Bodega", z[0]["id"]))]
    matriz(base.parent / "01_auxiliares/Matriz_capacidad_institucional.xlsx", [{**u, "n": i, "responsable": R[u["id"]]} for i, u in enumerate(U, 1)])

    # ---- 2. demanda
    escribir(data / "demanda_sitrep.csv", sitrep(uno(bases, "SitRep*.pdf"), dpa))

    # ---- 3a. stock comprometido: cabecera cantonal o parroquia rural; sin sector, ID, hora, parroquia reportada ni observación
    cab, filas = m13.leer(uno(bases, "Planificacion_ENOS*.xlsx"), "Base de datos"); S = {}
    for r in filas:
        cp, pd = dpa(r["Provincia"]); cc = D.canton(cp, r["Cantón"]); assert cc, r
        p, o = D.parroquia(cc, r["Parroquia"]); assert p, (r, o)
        if o: print("  !", o)
        k = (str(r["Fecha planificada"])[:10], cp, pd, cc, D.can[cc][0], p["DPA_PARROQ"], p["DPA_DESPAR"], "Cabecera cantonal" if p["txt"] == "CABECERA CANTONAL" else "Parroquia rural",
             r["Grupo"].strip().capitalize(), r["Producto"].strip(), r["Unidad"].strip())
        S[k] = S.get(k, 0) + r["Cantidad"]
    n = ["fecha_planificada", "cod_prov", "provincia_dpa", "cod_canton", "canton_dpa", "cod_parroquia", "parroquia_dpa", "tipo_parroquia", "grupo", "producto", "unidad"]
    S = [dict(zip(n, k), cantidad=v) for k, v in sorted(S.items())]
    ctrl = {r["Producto"]: r["Cantidad"] for r in m13.leer(uno(bases, "Planificacion_ENOS*.xlsx"), "Control")[1]}
    for prod in {s["producto"] for s in S}: assert sum(s["cantidad"] for s in S if s["producto"] == prod) == ctrl[prod], prod
    escribir(data / "stock_comprometido.csv", S)
    E = entregas(uno(bases, "analisis-enos-entregas*.xlsx"), D, dpa, nrm); escribir(data / "entregas_efectivas.csv", E)
    pc_p = data / "dpa_parroquias_centros.geojson"; pc = json.loads(pc_p.read_text(encoding="utf-8"))
    todas = json.loads((base.parent / "GEOPORTAL_MTDH/data/dpa_parroquias.geojson").read_text(encoding="utf-8"))
    tiene, cants = {f["properties"]["DPA_PARROQ"] for f in pc["features"]}, {s["cod_canton"] for s in S + E}
    nuevas = [f for f in todas["features"] if f["properties"]["DPA_CANTON"] in cants and f["properties"]["DPA_PARROQ"] not in tiene]
    if nuevas: pc["features"] += nuevas; pc_p.write_text(json.dumps(pc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    assert {s["cod_parroquia"] for s in S + E if s["cod_parroquia"]} <= {f["properties"]["DPA_PARROQ"] for f in pc["features"]}
    print(f"  capa de parroquias: +{len(nuevas)}")

    # ---- 3b. stock disponible: columna G de «Kits por provincia»
    w = load_workbook(uno(bases, "reporte-kits-disponibles*.xlsx"), data_only=True)["Kits por provincia"]
    assert w["A5"].value == "Provincia" and w["G5"].value == "Disponibles"
    g = re.search(r"Generado el (\d{2})/(\d{2})/(\d{4}), (\d{2}:\d{2})", w["A2"].value).groups(); K, tot = [], None
    for i in range(6, w.max_row + 1):
        a, v = w.cell(i, 1).value, w.cell(i, 7).value
        if a == "TOTAL": tot = v
        elif a and nrm(a) == "ZONA EN ESTUDIO": assert not v
        elif a: c, pd = dpa(a); K.append(dict(fecha_corte=f"{g[2]}-{g[1]}-{g[0]}", hora_corte=g[3], cod_prov=c, provincia_dpa=pd, disponibles=int(v)))
    assert len(K) == 24 and sum(k["disponibles"] for k in K) == tot, (len(K), tot)
    escribir(data / "stock_disponible.csv", K); print("  kits disponibles:", tot, "| < 100:", [k["provincia_dpa"] for k in K if k["disponibles"] < 100], "| > 1500:", [k["provincia_dpa"] for k in K if k["disponibles"] > 1500])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(*sys.argv[1:6])
