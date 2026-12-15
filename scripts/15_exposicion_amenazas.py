"""Exposición de los centros de acopio a amenazas y capas web de las categorías bajas.

1. Exposición: categorías de susceptibilidad a inundaciones (MAG – CGINA / SNGR) y a movimientos en masa (SNGR, 2011)
   que están a 200 m o menos de cada centro. Si hay varias, se registra la más alta. Se calcula con las geometrías
   originales (EPSG:32717), no con las capas simplificadas de la web.
   Expuesto = alguna categoría de Baja en adelante; «Sin susceptibilidad» no es exposición.
   «Sin evaluar» = el centro está en una zona NO APLICABLE de la capa (la de inundaciones no valora las ciudades) y no
   hay ninguna categoría de Baja en adelante dentro del radio: no equivale a «no expuesto».
   Escribe exp_inund y exp_movma en ../01_auxiliares/centros_acopio_interno.geojson (los publica el script 12) y el
   detalle en ../01_auxiliares/exposicion_centros_acopio.xlsx.
2. Capas web: PNG (celda de 100 m, EPSG:3857) de las categorías debajo de Media, y los PNG de movimientos en masa del
   Geoportal MTDH con los colores Alta (rojo) y Media (naranja) en el orden correcto.

Orden: 04 -> 05 -> 15 -> 12.
Uso (entorno geo): python -I scripts/15_exposicion_amenazas.py . <inundaciones.shp> <movma_2011.shp> <GEOPORTAL_MTDH/data>
"""
import json
import sys
from pathlib import Path

import numpy as np
import pyogrio
import pyproj
import rasterio.features as rf
import shapely
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from PIL import Image
from rasterio.transform import from_origin

RADIO = 200
V = "?v=2"  # cambiar si se regeneran los PNG, para que el navegador no use los guardados
NIVELES = ["Sin susceptibilidad", "Baja", "Media", "Alta", "Muy alta"]  # de menor a mayor
EQUIV = {"SIN": 0, "BAJA": 1, "MEDIA": 2, "ALTA": 3, "Sin Susceptibilidad": 0, "Baja": 1, "Media": 2, "Alta": 3, "Muy Alta": 4}
COLOR = {"inund": {0: "#EAF6FD", 1: "#BEE8FF"},
         "movma": {0: "#FFF8E1", 1: "#FFE3A0", 2: "#E69800", 3: "#E60000", 4: "#730000"}}


def leer(shp, campo):
    """Partes simples con su nivel (-1 = categoría sin valoración, p. ej. NO APLICABLE)."""
    g = pyogrio.read_dataframe(shp, columns=[campo])
    assert g.crs.to_epsg() == 32717, g.crs
    partes, idx = shapely.get_parts(g.geometry.values, return_index=True)
    nivel = g[campo].map(lambda v: EQUIV.get(v, -1)).to_numpy()[idx]
    print(Path(shp).name, len(partes), "partes;", "sin valoración:", sorted(set(g[campo]) - set(EQUIV)), flush=True)
    return partes, nivel


def exposicion(pts, partes, nivel):
    """Por punto: nivel en el sitio, nivel más alto a <= RADIO m y distancia a ese nivel."""
    arbol = shapely.STRtree(partes)
    ip, ig = arbol.query(pts, predicate="dwithin", distance=RADIO)
    dist = shapely.distance(pts[ip], partes[ig])
    out = []
    for i in range(len(pts)):
        n, d = nivel[ig[ip == i]], dist[ip == i]
        if not len(n) or n.max() < 0:
            out.append(("Sin evaluar", "Sin evaluar", ""))
            continue
        sitio = n[d == 0]
        punto = NIVELES[sitio.max()] if len(sitio) and sitio.max() >= 0 else "Sin evaluar"
        m = n.max()
        if m == 0 and punto == "Sin evaluar":
            out.append((punto, punto, ""))
        else:
            out.append((punto, NIVELES[m], round(float(d[n == m].min()))))
    return out


def guardar_png(mascara, color, ruta):
    im = Image.fromarray(mascara.astype("uint8")).convert("L")
    im = Image.fromarray(np.asarray(im), mode="P")
    im.putpalette([0, 0, 0, *(int(color[i:i + 2], 16) for i in (1, 3, 5))])
    im.save(ruta, optimize=True, transparency=0)
    print(" ", ruta.name, f"{ruta.stat().st_size / 1e6:.2f} MB", flush=True)


def ajustar(partes, nivel, limites, forma):
    """Rasteriza los niveles en la cuadrícula dada; en cada celda queda el más alto."""
    h, w = forma
    a3857 = pyproj.Transformer.from_crs(4326, 3857, always_xy=True)
    (s, o), (n, e) = limites
    x0, y0 = a3857.transform(o, s)
    x1, y1 = a3857.transform(e, n)
    tr = from_origin(x0, y1, (x1 - x0) / w, (y1 - y0) / h)
    t = pyproj.Transformer.from_crs(32717, 3857, always_xy=True)
    ras = np.full(forma, 255, dtype="uint8")
    for k in range(5):
        sel = partes[nivel == k]
        if not len(sel):
            continue
        geo = shapely.transform(sel, lambda c: np.column_stack(t.transform(c[:, 0], c[:, 1])))
        m = rf.rasterize(((g, 1) for g in geo), out_shape=forma, transform=tr, fill=0, dtype="uint8")
        ras[m == 1] = k
    return ras


def main(base, shp_inund, shp_movma, geoportal):
    base, geoportal = Path(base).resolve(), Path(geoportal)
    interno = base.parent / "01_auxiliares"
    ruta = interno / "centros_acopio_interno.geojson"
    gj = json.loads(ruta.read_text(encoding="utf-8"))
    P = [f["properties"] for f in gj["features"]]
    a_utm = pyproj.Transformer.from_crs(4326, 32717, always_xy=True)
    pts = shapely.points(np.column_stack(a_utm.transform([p["lon"] for p in P], [p["lat"] for p in P])))

    inu, inu_n = leer(shp_inund, "sui")
    mov, mov_n = leer(shp_movma, "movmasa")
    ei, em = exposicion(pts, inu, inu_n), exposicion(pts, mov, mov_n)
    for p, i, m in zip(P, ei, em):
        p["exp_inund"], p["exp_movma"] = i[1], m[1]
    ruta.write_text(json.dumps(gj, ensure_ascii=False, indent=1), encoding="utf-8")

    wb = Workbook()
    ws = wb.active
    ws.title = "EXPOSICION"
    cab = ["N.º", "Ciudad", "Provincia", "Cantón", "Dirección", "Inundaciones: en el punto", f"Inundaciones: más alta a {RADIO} m", "Distancia (m)",
           "Mov. en masa: en el punto", f"Mov. en masa: más alta a {RADIO} m", "Distancia (m)", "Expuesto (Baja o más)", "Expuesto (Media o más)"]
    ws.append(cab)
    expuesto = lambda i, m, desde: "Sí" if any(x[1] in NIVELES[desde:] for x in (i, m)) else "No"
    for p, i, m in sorted(zip(P, ei, em), key=lambda x: x[0]["n"]):
        ws.append([p["n"], p["ciudad"], p["provincia_dpa"], p["canton_dpa"], p["direccion"], *i, *m, expuesto(i, m, 1), expuesto(i, m, 2)])
    for c in ws[1]:
        c.font, c.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="454193")
        c.alignment = Alignment(wrap_text=True, horizontal="center", vertical="center")
    for col, ancho in zip("ABCDEFGHIJKLM", [6, 18, 20, 20, 46, 18, 18, 11, 18, 18, 11, 13, 13]):
        ws.column_dimensions[col].width = ancho
    ws.auto_filter.ref = ws.dimensions
    wb.save(interno / "exposicion_centros_acopio.xlsx")
    for nom, e in (("inundaciones", ei), ("mov. en masa", em)):
        print(nom, {k: sum(x[1] == k for x in e) for k in [*NIVELES, "Sin evaluar"]})
    print("expuestos (Baja o más):", sum(expuesto(i, m, 1) == "Sí" for i, m in zip(ei, em)), "| (Media o más):", sum(expuesto(i, m, 2) == "Sí" for i, m in zip(ei, em)))

    # capas web
    data = base / "data"
    meta = json.loads((geoportal / "susc_movimientos_masa_imagenes.json").read_text(encoding="utf-8"))
    altas = {4: "muy_alta", 3: "alta", 2: "media"}
    masc = {k: np.asarray(Image.open(geoportal / f"susc_movimientos_masa_{s}.png")) > 0 for k, s in altas.items()}
    forma = masc[2].shape
    arch = {}
    for k, s in altas.items():
        guardar_png(masc[k], COLOR["movma"][k], data / f"susc_movimientos_masa_{s}.png")
        arch[{4: "Muy Alta", 3: "Alta", 2: "Media"}[k]] = f"data/susc_movimientos_masa_{s}.png{V}"
    ocupado = masc[2] | masc[3] | masc[4]
    ras = ajustar(mov, mov_n, meta["limites"], forma)
    for k, s, nom in ((1, "baja", "Baja"), (0, "sin", "Sin")):
        guardar_png((ras == k) & ~ocupado, COLOR["movma"][k], data / f"susc_movimientos_masa_{s}.png")
        arch[nom] = f"data/susc_movimientos_masa_{s}.png{V}"
    (data / "susc_movimientos_masa_imagenes.json").write_text(json.dumps({"limites": meta["limites"], "archivos": arch}, ensure_ascii=False), encoding="utf-8")
    ras = ajustar(inu, inu_n, meta["limites"], forma)
    arch = {}
    for k, s, nom in ((1, "baja", "Baja"), (0, "sin", "Sin")):
        guardar_png(ras == k, COLOR["inund"][k], data / f"susc_inundaciones_{s}.png")
        arch[nom] = f"data/susc_inundaciones_{s}.png{V}"
    (data / "susc_inundaciones_imagenes.json").write_text(json.dumps({"limites": meta["limites"], "archivos": arch}, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main(*sys.argv[1:5])
