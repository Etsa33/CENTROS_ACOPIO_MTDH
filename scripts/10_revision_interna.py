"""Genera el Excel de REVISIÓN INTERNA (DGID) con todas las observaciones técnicas de cada centro:
validación DPA, parroquia y calles (OpenStreetMap), fuente y corrección de la coordenada, y coordenadas
propuestas según el cruce de calles (script 08). No se publica: va a 01_auxiliares.

Uso (entorno conda geo): python -I 10_revision_interna.py <carpeta CENTROS_ACOPIO> <salida.xlsx> [<matriz_calles.xlsx>]
"""
import json
import sys
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

LADO = Side(style="thin", color="B9A9DA")
BORDE = Border(left=LADO, right=LADO, top=LADO, bottom=LADO)
GRUPOS = [
    ("Centro de acopio", "8C79B8", [("N.º", "n", 6), ("N.º en la matriz anterior", "n_matriz", 10),("Provincia", "provincia_dpa", 16), ("Cantón", "canton_dpa", 18),
                                    ("Parroquia (DPA)", "parroquia_dpa", 20), ("Tipo de parroquia", "tipo_parroquia", 18),
                                    ("Ciudad", "ciudad", 16), ("Dirección", "direccion", 40)]),
    ("Coordenada publicada", "454193", [("Latitud", "lat", 12), ("Longitud", "lon", 12), ("Enlace Google Maps", "_gmaps", 14),
                                        ("Fuente de la coordenada", "fuente_coord", 30), ("Lugar que muestra el enlace", "lugar_gmaps", 34),
                                        ("Precisión", "precision", 14), ("Coordenada corregida", "coord_corregida", 11),
                                        ("Observación DPA", "obs_dpa", 30)]),
    ("Validación", "B45309", [("Resultado", "_val", 16), ("Polígono DPA", "coincide_dpa", 10),
                              ("Parroquia OSM", "parroquia_osm", 18), ("Validación parroquia", "val_parroquia_osm", 16),
                              ("Validación calles", "val_calles", 14), ("Detalle de calles", "calles_detalle", 44)]),
    ("Coordenada según calles (propuesta)", "2E7D32", [("Latitud según calles", "_lat_c", 13), ("Longitud según calles", "_lon_c", 13),
                                                       ("Nota", "_nota_c", 50)]),
    ("Decisión DGID", "6B7280", [("¿Qué coordenada usar?", "_dec", 18), ("Comentario", "_com", 30)]),
]
COLOR_VAL = {"Validado": "E2F0D9", "Validación parcial": "FFF3D6", "Revisar": "F8D7DA"}


def validacion(p):
    if p.get("coincide_dpa") != "Sí" or p.get("val_calles") == "No coincide" or p.get("val_parroquia_osm") == "No coincide":
        return "Revisar"
    return "Validado" if p.get("val_calles") == "Coincide" else "Validación parcial"


def main(base, salida, calles=None):
    base = Path(base).resolve()
    ps = sorted((f["properties"] for f in json.loads((base.parent / "01_auxiliares/centros_acopio_interno.geojson").read_text(encoding="utf-8"))["features"]),
                key=lambda p: p["n"])
    prop = {}
    if calles:
        ws = load_workbook(calles)["PUNTOS_DONACION"]
        cab = [c.value for c in ws[5]]
        i = cab.index("Latitud según calles")
        for r in ws.iter_rows(min_row=6, values_only=True):
            if isinstance(r[0], (int, float)):
                prop[int(r[0])] = (r[i], r[i + 1], r[i + 2])
    wb = Workbook()
    ws = wb.active
    ws.title = "REVISION_COORDENADAS"
    ws["A1"] = "Centros de acopio – revisión interna de coordenadas (DGID)"
    ws["A1"].font = Font(name="Arial", size=14, bold=True, color="454193")
    ws["A2"] = ("Uso interno: no publicar. Validación con DPA 2026 (MDG) y OpenStreetMap. «Revisar»: el punto no coincide con la "
                "parroquia o con las calles de la dirección. Coordenada según calles: cruce de las calles de la dirección en OpenStreetMap.")
    ws["A2"].font = Font(name="Arial", size=9, italic=True, color="595959")
    ws.sheet_view.showGridLines = False
    c = 1
    for tit, color, cols in GRUPOS:
        ws.merge_cells(start_row=4, start_column=c, end_row=4, end_column=c + len(cols) - 1)
        ws.cell(4, c, tit)
        for k, (h, _, w) in enumerate(cols):
            for r in (4, 5):
                cell = ws.cell(r, c + k)
                cell.fill = PatternFill("solid", fgColor=color)
                cell.font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
                cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
                cell.border = BORDE
            ws.cell(5, c + k, h)
            ws.column_dimensions[get_column_letter(c + k)].width = w
        c += len(cols)
    ws.row_dimensions[5].height = 40
    cols = [x for _, _, cs in GRUPOS for x in cs]
    for i, p in enumerate(ps, 6):
        lc = prop.get(p.get("n_matriz", p["n"]), ("", "", ""))  # la matriz con calles usa el N.º original
        val = validacion(p)
        extra = {"_gmaps": "Ver en mapa", "_val": val, "_lat_c": lc[0], "_lon_c": lc[1], "_nota_c": lc[2], "_dec": "", "_com": ""}
        for j, (_, k, _) in enumerate(cols, 1):
            cell = ws.cell(i, j, extra[k] if k in extra else p.get(k, ""))
            cell.font = Font(name="Arial", size=10)
            cell.border = BORDE
            cell.alignment = Alignment(vertical="center", wrap_text=k in ("direccion", "calles_detalle", "_nota_c", "lugar_gmaps", "fuente_coord", "obs_dpa"))
            if k in ("lat", "lon", "_lat_c", "_lon_c") and cell.value not in ("", None):
                cell.number_format = "0.0000000"
            if k == "_gmaps":
                cell.hyperlink = f"https://www.google.com/maps?q={p['lat']},{p['lon']}"
                cell.font = Font(name="Arial", size=10, color="0563C1", underline="single")
            if k == "_val":
                cell.fill = PatternFill("solid", fgColor=COLOR_VAL[val])
                cell.font = Font(name="Arial", size=10, bold=True)
    fin = 5 + len(ps)
    ws.freeze_panes = "C6"
    ws.auto_filter.ref = f"A5:{get_column_letter(len(cols))}{fin}"
    # resumen
    wr = wb.create_sheet("RESUMEN")
    wr["A1"] = "Resumen de la validación"
    wr["A1"].font = Font(name="Arial", size=12, bold=True, color="454193")
    filas = [("Resultado", "Centros")] + [(v, sum(validacion(p) == v for p in ps)) for v in COLOR_VAL] + [("Total", len(ps))]
    for i, (a, b) in enumerate(filas, 3):
        wr.cell(i, 1, a).font = Font(name="Arial", size=10, bold=i in (3, 3 + len(filas) - 1))
        wr.cell(i, 2, b).font = Font(name="Arial", size=10, bold=i in (3, 3 + len(filas) - 1))
    wr.column_dimensions["A"].width = 22
    Path(salida).parent.mkdir(parents=True, exist_ok=True)
    wb.save(salida)
    print("->", salida, {v: sum(validacion(p) == v for p in ps) for v in COLOR_VAL})


if __name__ == "__main__":
    main(*sys.argv[1:4])
