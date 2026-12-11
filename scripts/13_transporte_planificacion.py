"""Codifica con la DPA 2026 (MDG) el levantamiento de transporte y la planificación de entregas del MTDH.

Entradas:
  - base_transporte_dashboard_AAAA-MM-DD.xlsx (hoja Transporte: camionetas y camiones disponibles, operativos y
    no operativos por dirección provincial o distrital).
  - planificacion_territorial_AAAA-MM-DD.xlsx (hoja planificacion: kits e ítems planificados por parroquia y sector).
    No tiene relación con los centros de acopio: es la entrega que hará el MTDH.
  - ORGANIZACION_TERRITORIAL_PARROQUIAL.shp del MDG (solo atributos).

Salidas:
  - ../01_auxiliares/transporte_planificacion_DPA.xlsx: matrices con los códigos DPA y la hoja OBSERVACIONES
    (lo que no cuadra). Uso interno.
  - data/transporte.csv, data/planificacion.csv y data/planificacion_items.csv: lo que lee el mapa.

Uso (entorno geo):
  python -I scripts/13_transporte_planificacion.py . <transporte.xlsx> <planificacion.xlsx> <ORGANIZACION_TERRITORIAL_PARROQUIAL.shp>
"""
import csv
import difflib
import sys
import unicodedata
from pathlib import Path

import geopandas as gpd
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

PROVINCIAS_ZNL = {"90"}  # zonas no delimitadas


def nrm(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().upper()
    return " ".join(s.replace("-", " ").replace(".", " ").split())


def leer(xlsx, hoja=0):
    wb = load_workbook(xlsx, data_only=True)
    ws = wb[hoja] if isinstance(hoja, str) else wb.worksheets[hoja]  # la primera hoja es la base
    filas = list(ws.iter_rows(values_only=True))
    cab = [str(c).strip() for c in filas[0]]
    return cab, [dict(zip(cab, r)) for r in filas[1:] if any(v not in (None, "") for v in r)]


def num(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


class DPA:
    def __init__(self, shp):
        d = gpd.read_file(shp, ignore_geometry=True)
        self.par = d[~d["DPA_PROVIN"].isin(PROVINCIAS_ZNL) & (d["DPA_DESPRO"] != "ISLA")].to_dict("records")
        self.prov = {r["DPA_PROVIN"]: r["DPA_DESPRO"] for r in self.par}
        self.can = {r["DPA_CANTON"]: (r["DPA_DESCAN"], r["DPA_PROVIN"]) for r in self.par}

    def provincia(self, nombre):
        n = nrm(nombre)
        for k, v in self.prov.items():
            if nrm(v) == n:
                return k
        m = difflib.get_close_matches(n, [nrm(v) for v in self.prov.values()], 1, 0.8)
        return next((k for k, v in self.prov.items() if m and nrm(v) == m[0]), None)

    def canton(self, cp, nombre, prefijo=False):
        cands = {k: nrm(v[0]) for k, v in self.can.items() if v[1] == cp}
        n = nrm(nombre)
        for k, v in cands.items():
            if v == n or (prefijo and (n.startswith(v + " ") or n == v or v.startswith(n + " "))):
                return k
        m = difflib.get_close_matches(n, list(cands.values()), 1, 0.8)
        return next((k for k, v in cands.items() if m and v == m[0]), None)

    def parroquia(self, cc, nombre):
        """Devuelve (registro, observación)."""
        regs = [r for r in self.par if r["DPA_CANTON"] == cc]
        n = nrm(nombre)
        cab = "CABECERA CANTONAL" in n
        n = nrm(n.replace("(CABECERA CANTONAL)", "").replace("CABECERA CANTONAL", ""))
        for r in regs:
            if nrm(r["DPA_DESPAR"]) == n:
                return r, ""
        cerc = [r for r in regs if n and (n in nrm(r["DPA_DESPAR"]).split() or nrm(r["DPA_DESPAR"]).endswith(" " + n))]
        if len(cerc) == 1:
            return cerc[0], f"Nombre aproximado: «{nombre}» se asignó a {cerc[0]['DPA_DESPAR']}."
        m = difflib.get_close_matches(n, [nrm(r["DPA_DESPAR"]) for r in regs], 1, 0.75)
        if m:
            r = next(r for r in regs if nrm(r["DPA_DESPAR"]) == m[0])
            return r, f"Nombre aproximado: «{nombre}» se asignó a {r['DPA_DESPAR']}."
        cabecera = next((r for r in regs if r["txt"] == "CABECERA CANTONAL"), None)
        if cabecera:
            obs = "" if cab else (f"«{nombre}» no es parroquia rural en la DPA MDG (probablemente parroquia urbana): "
                                  f"se asignó a la cabecera cantonal {cabecera['DPA_DESPAR']}.")
            return cabecera, obs
        return None, f"No se encontró la parroquia «{nombre}» en el cantón."


def transporte(rows, dpa, obs):
    out = []
    for i, r in enumerate(rows, 2):
        cp = dpa.provincia(r["provincia"])
        nivel = str(r["nivel_territorial"] or "").strip()
        dirn = str(r["direccion_territorial"] or "").strip()
        if not cp:
            obs.append(("TRANSPORTE", i, dirn, f"Provincia «{r['provincia']}» no encontrada en la DPA.")); continue
        if nivel == "Distrital" and " - " in dirn:
            sede = dirn.split(" - ", 1)[1]
            cc = dpa.canton(cp, sede, prefijo=True) or dpa.canton(cp, sede.split("(")[0].split()[0], prefijo=True)
            # «QUITO NORTE / SUR» -> DISTRITO METROPOLITANO DE QUITO
            cc = cc or next((k for k, (nm, p) in dpa.can.items() if p == cp and nrm(nm).endswith(" " + nrm(sede).split()[0])), None)
            if not cc:
                obs.append(("TRANSPORTE", i, dirn, f"No se identificó el cantón sede «{sede}»: se asignó a la capital provincial."))
                cc = f"{cp}01"
        else:
            cc = f"{cp}01"  # dirección provincial: sede en la capital provincial
        d, o, no = num(r["disponibles"]), num(r["operativos"]), num(r["no_operativos"])
        if d is None and o is None and no is None:
            continue  # tipo de vehículo sin reporte (p. ej. furgoneta vacía): no se cuenta
        if None not in (d, o, no) and d != o + no:
            obs.append(("TRANSPORTE", i, f"{dirn} · {r['tipo_vehiculo']}", f"Disponibles ({d}) ≠ operativos ({o}) + no operativos ({no})."))
        if d and o == 0:
            obs.append(("TRANSPORTE", i, f"{dirn} · {r['tipo_vehiculo']}", f"{d} disponible(s) y 0 operativos: confirmar."))
        out.append({"fecha_corte": str(r["fecha_corte"])[:10], "cod_prov": cp, "provincia_dpa": dpa.prov[cp],
                    "cod_canton": cc, "canton_dpa": dpa.can[cc][0], "nivel_territorial": nivel,
                    "direccion_territorial": dirn, "tipo_vehiculo": str(r["tipo_vehiculo"]).strip(),
                    "disponibles": d or 0, "operativos": o or 0, "no_operativos": no or 0, "id_kobo": r.get("id_kobo") or ""})
    rep = {t["cod_prov"] for t in out}
    for cp in sorted(dpa.prov):
        if cp not in rep:
            obs.append(("TRANSPORTE", "", dpa.prov[cp], "Provincia sin reporte de transporte en este corte."))
    return out


def cotejar_resumen(xlsx, T, dpa, obs):
    """Compara la base con la hoja resumen_provincial, si existe."""
    try:
        _, res = leer(xlsx, "resumen_provincial")
    except KeyError:
        return
    for r in res:
        cp = dpa.provincia(r["provincia"])
        for tipo, pref in (("camioneta", "camionetas"), ("camion", "camiones"), ("furgoneta", "furgonetas")):
            regs = [t for t in T if t["cod_prov"] == cp and nrm(t["tipo_vehiculo"]).lower() == tipo]
            for k, campo in (("disponibles", f"{pref}_disponibles"), ("operativos", f"{pref}_operativos" if tipo == "camion" else f"{pref}_operativas")):
                v = num(r.get(campo))
                s = sum(t[k] for t in regs)
                if v is not None and v != s:
                    obs.append(("TRANSPORTE", "", f"{r['provincia']} · {pref}", f"Resumen provincial dice {v} {k}, la base suma {s}."))


def planificacion(rows, dpa, obs):
    out, items = [], []
    for i, r in enumerate(rows, 2):
        cp = dpa.provincia(r["provincia"])
        cc = cp and dpa.canton(cp, r["canton"])
        lugar = f"{r['parroquia']} ({r['canton']}, {r['provincia']})"
        if not cc:
            obs.append(("PLANIFICACION", i, lugar, "Provincia o cantón no encontrado en la DPA.")); continue
        p, o = dpa.parroquia(cc, r["parroquia"])
        if o:
            obs.append(("PLANIFICACION", i, lugar, o))
        if not p:
            continue
        pid = f"PL-{len(out) + 1:03d}"
        kits = num(r["kits_planificados"]) or 0
        out.append({"id": pid, "fecha_planificada": str(r["fecha_planificada"])[:10], "cod_prov": cp, "provincia_dpa": dpa.prov[cp],
                    "cod_canton": cc, "canton_dpa": dpa.can[cc][0], "cod_parroquia": p["DPA_PARROQ"], "parroquia_dpa": p["DPA_DESPAR"],
                    "tipo_parroquia": p["txt"], "parroquia_reportada": str(r["parroquia"]).strip(), "sector": str(r["sector"] or "").strip(),
                    "kits_planificados": kits, "id_formulario": r.get("id_formulario") or ""})
        agua = nrm(r.get("agua_planificada")) in ("SI", "S")
        cant = num(r.get("cantidad_agua"))
        if agua and not cant:
            obs.append(("PLANIFICACION", i, lugar, "Agua planificada = Sí, pero sin cantidad ni unidad."))
        if not agua and cant:
            obs.append(("PLANIFICACION", i, lugar, f"Agua planificada = No, pero con cantidad {cant}."))
        if cant:
            items.append({"id_plan": pid, "item": "Agua", "cantidad": cant, "unidad": str(r.get("unidad_agua") or "").strip() or "Unidades"})
    return out, items


def escribir_csv(p, filas, campos):
    with open(p, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, campos, extrasaction="ignore"); w.writeheader(); w.writerows(filas)


def hoja(wb, nombre, filas, campos, color):
    ws = wb.create_sheet(nombre)
    b = Side(style="thin", color="B9A9DA")
    for j, (tit, k, ancho) in enumerate(campos, 1):
        c = ws.cell(1, j, tit)
        c.fill = PatternFill("solid", fgColor=color); c.font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True); c.border = Border(b, b, b, b)
        ws.column_dimensions[c.column_letter].width = ancho
        for i, f in enumerate(filas, 2):
            d = ws.cell(i, j, f.get(k, "") if isinstance(f, dict) else f[j - 1])
            d.font = Font(name="Arial", size=10); d.border = Border(b, b, b, b); d.alignment = Alignment(vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 36; ws.freeze_panes = "A2"
    if filas:
        ws.auto_filter.ref = f"A1:{ws.cell(1, len(campos)).column_letter}{len(filas) + 1}"


def main(base, tr_xlsx, pl_xlsx, shp):
    base = Path(base).resolve()
    dpa = DPA(shp)
    obs = []
    _, tr = leer(tr_xlsx)
    _, pl = leer(pl_xlsx)
    T = transporte(tr, dpa, obs)
    cotejar_resumen(tr_xlsx, T, dpa, obs)
    P, I = planificacion(pl, dpa, obs)

    escribir_csv(base / "data/transporte.csv", T, ["fecha_corte", "cod_prov", "provincia_dpa", "cod_canton", "canton_dpa",
                 "nivel_territorial", "direccion_territorial", "tipo_vehiculo", "disponibles", "operativos", "no_operativos"])
    escribir_csv(base / "data/planificacion.csv", P, ["id", "fecha_planificada", "cod_prov", "provincia_dpa", "cod_canton", "canton_dpa",
                 "cod_parroquia", "parroquia_dpa", "tipo_parroquia", "sector", "kits_planificados"])
    escribir_csv(base / "data/planificacion_items.csv", I, ["id_plan", "item", "cantidad", "unidad"])

    wb = Workbook(); wb.remove(wb.active)
    dpa_cols = [("Cód. provincia (DPA)", "cod_prov", 10), ("Provincia (DPA)", "provincia_dpa", 18),
                ("Cód. cantón (DPA)", "cod_canton", 10), ("Cantón (DPA)", "canton_dpa", 18)]
    hoja(wb, "TRANSPORTE", T, [("Fecha de corte", "fecha_corte", 12), *dpa_cols, ("Nivel territorial", "nivel_territorial", 12),
         ("Dirección territorial (cantón = sede)", "direccion_territorial", 46), ("Tipo de vehículo", "tipo_vehiculo", 12),
         ("Disponibles", "disponibles", 11), ("Operativos", "operativos", 11), ("No operativos", "no_operativos", 11), ("ID Kobo", "id_kobo", 12)], "454193")
    it = {i["id_plan"]: i for i in I}
    for p in P:
        p["_agua"] = it.get(p["id"], {}).get("cantidad", ""); p["_unid"] = it.get(p["id"], {}).get("unidad", "")
    hoja(wb, "PLANIFICACION", P, [("ID", "id", 8), ("Fecha planificada", "fecha_planificada", 12), *dpa_cols,
         ("Cód. parroquia (DPA)", "cod_parroquia", 11), ("Parroquia (DPA)", "parroquia_dpa", 22), ("Tipo de parroquia", "tipo_parroquia", 18),
         ("Parroquia reportada", "parroquia_reportada", 22), ("Sector", "sector", 22), ("Kits planificados", "kits_planificados", 11),
         ("Agua (cantidad)", "_agua", 10), ("Unidad", "_unid", 10), ("ID formulario", "id_formulario", 12)], "2E7D32")
    hoja(wb, "OBSERVACIONES", obs, [("Matriz", 0, 16), ("Fila en el Excel original", 1, 10), ("Registro", 2, 50), ("Observación", 3, 70)], "B45309")
    out = base.parent / "01_auxiliares/transporte_planificacion_DPA.xlsx"
    wb.save(out)

    # la capa de parroquias del mapa debe cubrir también los cantones planificados o con transporte
    # (se toman de la DPA limpia del geoportal: misma fuente MDG y la misma limpieza topológica)
    pc_p = base / "data/dpa_parroquias_centros.geojson"
    todas_p = base.parent / "GEOPORTAL_MTDH/data/dpa_parroquias.geojson"
    if todas_p.exists():
        import json
        pc, todas = json.loads(pc_p.read_text(encoding="utf-8")), json.loads(todas_p.read_text(encoding="utf-8"))
        tiene = {f["properties"]["DPA_PARROQ"] for f in pc["features"]}
        cants = {r["cod_canton"] for r in P + T}
        nuevas = [f for f in todas["features"] if f["properties"]["DPA_CANTON"] in cants and f["properties"]["DPA_PARROQ"] not in tiene]
        if nuevas:
            pc["features"] += nuevas
            pc_p.write_text(json.dumps(pc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"Capa de parroquias: +{len(nuevas)} parroquias de cantones planificados o con transporte")

    tot = lambda tipo, k: sum(t[k] for t in T if t["tipo_vehiculo"].lower().startswith(tipo))
    print(f"Transporte: {len(T)} filas · camionetas {tot('camioneta', 'disponibles')}/{tot('camioneta', 'operativos')} · camiones {tot('camión', 'disponibles')}/{tot('camión', 'operativos')} · furgonetas {tot('furgoneta', 'disponibles')}/{tot('furgoneta', 'operativos')} (disponibles/operativos)")
    print(f"Planificación: {len(P)} lugares · {sum(p['kits_planificados'] for p in P)} kits · ítems {[(i['item'], i['cantidad'], i['unidad']) for i in I]}")
    print(f"{len(obs)} observaciones -> {out}")
    for o in obs:
        print("  ", o)


if __name__ == "__main__":
    main(*sys.argv[1:5])
