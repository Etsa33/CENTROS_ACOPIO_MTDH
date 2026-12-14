"""Propone coordenadas según las calles de la dirección (cruce de calles en OpenStreetMap)
para los centros cuya validación de calles no dio «Coincide».

- Dos calles: punto de cruce (nodo compartido o punto de máxima cercanía entre las dos vías).
- Una sola calle: punto de esa calle más cercano a la coordenada actual.
Se busca en un radio de 3 km alrededor de la coordenada actual y, si hay varios cruces, se toma el más cercano.

Salida: copia de la matriz con tres columnas nuevas (no modifica el original):
  <matriz>_calles.xlsx  →  Latitud según calles · Longitud según calles · Nota coordenadas según calles
Uso: python -I 08_coordenadas_calles.py <carpeta CENTROS_ACOPIO> <matriz.xlsx>
"""
import importlib.util
import json
import math
import re
import sys
import time
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

BASE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("v05", BASE / "05_validar_parroquia_calles.py")
v05 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v05)
CALLES, sin_tildes, consulta = v05.CALLES, v05.sin_tildes, v05.consulta


def m(lat1, lon1, lat2, lon2):
    k = 111320
    return math.hypot((lat2 - lat1) * k, (lon2 - lon1) * k * math.cos(math.radians(lat1)))


def punto_mas_cercano(lat, lon, geom):
    """punto de una polilínea más cercano a (lat, lon)"""
    mejor = None
    for a, b in zip(geom, geom[1:]):
        ax, ay, bx, by = a["lon"], a["lat"], b["lon"], b["lat"]
        c = math.cos(math.radians(lat))
        dx, dy = (bx - ax) * c, by - ay
        t = 0 if dx == dy == 0 else max(0, min(1, (((lon - ax) * c) * dx + (lat - ay) * dy) / (dx * dx + dy * dy)))
        p = (ay + t * (by - ay), ax + t * (bx - ax))
        d = m(lat, lon, *p)
        if not mejor or d < mejor[0]:
            mejor = (d, p)
    return mejor


def cruces(wa, wb):
    """nodos compartidos o puntos de máxima cercanía (< 25 m) entre dos grupos de vías"""
    out = []
    for a in wa:
        for b in wb:
            comunes = set(a["nodes"]) & set(b["nodes"])
            for n in comunes:
                g = a["geometry"][a["nodes"].index(n)]
                out.append((g["lat"], g["lon"], f"cruce {a['tags']['name']} y {b['tags']['name']}"))
            if not comunes:
                d, p = min((punto_mas_cercano(g["lat"], g["lon"], b["geometry"]) for g in a["geometry"]), key=lambda x: x[0])
                if d < 25:
                    out.append((p[0], p[1], f"cruce aproximado {a['tags']['name']} y {b['tags']['name']} ({d:.0f} m)"))
    return out


def main(base, matriz):
    base, matriz = Path(base).resolve(), Path(matriz)
    gj = json.loads((base.parent / "01_auxiliares/centros_acopio_interno.geojson").read_text(encoding="utf-8"))
    res = {}
    for f in gj["features"]:
        p = f["properties"]
        n, (lon, lat) = p.get("n_matriz", p["n"]), f["geometry"]["coordinates"]  # resultados por N.º de la matriz
        pats = CALLES.get(n, [])
        if p.get("val_calles") == "Coincide" or not pats:
            continue
        q = f'[out:json][timeout:90];way["highway"]["name"](around:3000,{lat},{lon});out body geom;'
        try:
            js = consulta(q)
        except Exception as e:  # noqa: BLE001
            res[n] = ("", "", f"Sin respuesta de OpenStreetMap ({e})")
            continue
        ways = [w for w in js["elements"] if w["type"] == "way" and "geometry" in w]
        grupos = [[w for w in ways if re.search(pt, sin_tildes(w["tags"]["name"]))] for pt in pats]
        if len(pats) >= 2 and all(grupos[:2]):
            cand = cruces(grupos[0], grupos[1])
            if cand:
                la, lo, nota = min(cand, key=lambda c: m(lat, lon, c[0], c[1]))
                res[n] = (round(la, 7), round(lo, 7), f"{nota}; a {m(lat, lon, la, lo):.0f} m de la coordenada actual")
            else:
                res[n] = ("", "", "Las calles existen en OpenStreetMap pero no se cruzan: verificar en campo")
        elif grupos and grupos[0]:
            d, (la, lo) = min((punto_mas_cercano(lat, lon, w["geometry"]) for w in grupos[0]), key=lambda x: x[0])
            res[n] = (round(la, 7), round(lo, 7), f"punto más cercano de {grupos[0][0]['tags']['name']} (solo una calle en la dirección); a {d:.0f} m")
        else:
            faltan = [pt for pt, g in zip(pats, grupos) if not g]
            res[n] = ("", "", f"Calle(s) no encontradas en OpenStreetMap a menos de 3 km: {', '.join(faltan)}. Verificar en campo")
        print(n, p["ciudad"], res[n], flush=True)
        time.sleep(2)

    wb = load_workbook(matriz)
    ws = wb["PUNTOS_DONACION"]
    c0 = ws.max_column + 1
    lado = Side(style="thin", color="B9A9DA")
    borde = Border(left=lado, right=lado, top=lado, bottom=lado)
    ws.merge_cells(start_row=4, start_column=c0, end_row=4, end_column=c0 + 2)
    ws.cell(4, c0, "Coordenadas según calles de la dirección (OpenStreetMap)")
    for j, (h, w) in enumerate([("Latitud según calles", 14), ("Longitud según calles", 14), ("Nota coordenadas según calles", 60)]):
        for r in (4, 5):
            c = ws.cell(r, c0 + j)
            c.fill = PatternFill("solid", fgColor="B45309")
            c.font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
            c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            c.border = borde
        ws.cell(5, c0 + j, h)
        ws.column_dimensions[ws.cell(5, c0 + j).column_letter].width = w
    for r in range(6, ws.max_row + 1):
        n = ws.cell(r, 1).value
        if not isinstance(n, (int, float)):
            continue
        la, lo, nota = res.get(int(n), ("", "", "No requiere: las calles coinciden con la coordenada actual"))
        for j, v in enumerate([la, lo, nota]):
            c = ws.cell(r, c0 + j, v)
            c.font = Font(name="Arial", size=10)
            c.border = borde
            c.alignment = Alignment(vertical="center", wrap_text=j == 2)
            if j < 2 and v != "":
                c.number_format = "0.0000000"
                c.fill = PatternFill("solid", fgColor="FFF3D6")
    salida = matriz.with_name(matriz.stem + "_calles.xlsx")
    wb.save(salida)
    print("->", salida)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
