"""Validación fina de cada centro: parroquia (incluidas las urbanas) y calles de la dirección.

La DPA 2026 (MDG) no trae polígonos de parroquias urbanas: para ellas se consulta en OpenStreetMap
qué límites administrativos contienen el punto (is_in). Las calles se validan midiendo la distancia
del punto a cada calle nombrada en la dirección (vías de OSM a menos de 300 m).

Criterio de calles:  Coincide = las calles nombradas están a ≤ 60 m (el punto está en el cruce o la cuadra)
                     Cerca    = al menos una calle nombrada a ≤ 150 m
                     No coincide = ninguna calle nombrada a ≤ 150 m (aunque OSM sí las tenga más lejos)
                     Sin datos OSM = las calles no tienen nombre en OSM cerca del punto

Uso: python -I 05_validar_parroquia_calles.py <carpeta CENTROS_ACOPIO>
Escribe los campos val_* en ../01_auxiliares/centros_acopio_interno.geojson y ../01_auxiliares/validacion_parroquia_calles.csv
(uso interno: no se publican).
"""
import csv
import json
import math
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

ESPEJOS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
           "https://overpass.private.coffee/api/interpreter"]

# Calles que nombra la dirección (expresiones regulares sobre el nombre en OSM, sin tildes, minúsculas)
CALLES = {
    1: ["remigio crespo", "los rios"], 2: ["\\bloja\\b", "\\bsucre\\b"], 3: ["luntur", "interocean"],
    4: ["eloy alfaro", "\\bazuay\\b"], 5: ["primera constituyente", "5 de junio|cinco de junio"],
    6: ["leon borja", "espectador"], 7: ["palmeras", "junin"], 8: ["sanchez de orellana", "fernando ruiz"],
    9: ["mariano castillo", "\\bsucre\\b"], 10: ["guaytambos", "montalvo"], 11: ["\\bbolivar\\b", "montalvo|rocafuerte"],
    12: ["armada nacional", "tacito ortiz"], 13: ["francisco de orellana", "justino cornejo"],
    14: ["illingworth", "pichincha"], 15: ["amazonas", "\\bchone\\b"], 16: ["amazonas", "roberto nu"],
    17: ["17 de septiembre|diecisiete de septiembre", "cristobal colon"], 18: ["manabi"], 19: ["quevedo"],
    20: ["boyaca", "palmeras"], 21: ["ejercito", "carchi|sucre"], 22: ["eloy alfaro", "olmedo"],
    23: ["10 de agosto|diez de agosto", "carchi|imbabura"], 24: ["franco romero"],
    25: ["kennedy", "garcia moreno|8 de noviembre|ocho de noviembre"], 26: ["lauro guerrero", "venezuela"],
    27: ["centenario", "\\bchile\\b"], 28: ["barona", "olmedo|mejia"], 29: ["segunda|2da|\\b2\\b", "\\bc\\b"],
    30: ["16 de octubre|dieciseis de octubre", "tres fundadores|3 fundadores"], 31: ["armando arias", "ivan riofrio|riofrio"],
    32: ["\\bpano\\b", "victor hugo"], 33: ["enrique castillo", "\\bquito\\b"], 34: ["ceslao marin", "rocafuerte"],
    35: ["6 de diciembre|seis de diciembre", "wilson"], 36: ["hugo ortiz", "quevedo"], 37: ["veracruz", "pedro bedon"],
    38: ["luis cordero", "solano|serrano"], 39: ["zafrero", "manuel j|iglesias"], 40: ["alamos", "olivos"],
    41: ["\\bbolivar\\b", "atahualpa"], 42: ["veintimilla"], 43: [], 44: ["carlos espinoza larrea|espinoza larrea"],
    45: ["13 de abril|trece de abril", "\\bquito\\b"], 46: ["pedro narvaez", "maria pijal|pijal"],
    47: ["24 de mayo|veinticuatro de mayo", "salinas"], 48: ["arturo perez", "julio miguel aguinaga|miguel aguinaga"],
    49: ["manabi", "rio amazonas|amazonas"], 50: ["malecon|alberto santos", "3 de noviembre|tres de noviembre"],
    51: ["marcos aray"], 52: ["oliva miranda", "san agustin"],
    53: ["pareja diezcanseco", "noboa"],  # Ambato, Pareja Diezcanseco (listado oficial, reemplaza al N.º 10)
}


def sin_tildes(s):
    return unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()


def consulta(q):
    data = urllib.parse.urlencode({"data": q}).encode()
    ult = None
    for i in range(12):  # los servidores devuelven 429/504 o HTML cuando están saturados
        req = urllib.request.Request(ESPEJOS[i % len(ESPEJOS)], data=data, headers={"User-Agent": "geoportal-centros-acopio/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                js = json.loads(r.read().decode("utf-8"))
                if "remark" in js and "runtime error" in js["remark"]:
                    raise RuntimeError(js["remark"])
                return js
        except Exception as e:  # noqa: BLE001
            ult = e
            time.sleep(8 + 4 * i)
    raise ult


def dist_m(lat, lon, geom):
    """Distancia mínima (m) del punto a una polilínea [{lat,lon},...] (proyección local equirectangular)."""
    k = 111320.0
    cx = math.cos(math.radians(lat))
    px, py = 0.0, 0.0
    pts = [((g["lon"] - lon) * k * cx, (g["lat"] - lat) * k) for g in geom]
    best = float("inf")
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] or pts):
        dx, dy = x2 - x1, y2 - y1
        t = 0 if dx == dy == 0 else max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(x1 + t * dx - px, y1 + t * dy - py))
    return best


def main(base):
    base = Path(base).resolve()
    gjp = base.parent / "01_auxiliares/centros_acopio_interno.geojson"  # uso interno: no se publica
    gj = json.loads(gjp.read_text(encoding="utf-8"))
    salida = []
    # caché por coordenada: si el script se corta, al volver a correrlo retoma donde quedó
    cache_p = base.parent / "01_auxiliares/centros_acopio_intermedios/osm_validacion_cache.json"
    cache = json.loads(cache_p.read_text(encoding="utf-8")) if cache_p.exists() else {}
    # consulta por lotes de los puntos que faltan (una sola petición; separadores con «make»)
    faltan = [ft for ft in gj["features"]
              if f"{ft['geometry']['coordinates'][1]:.6f},{ft['geometry']['coordinates'][0]:.6f}" not in cache]
    for i in range(0, len(faltan), 5):
        lote = faltan[i:i + 5]
        partes = ["[out:json][timeout:300];"]
        for ft in lote:
            lo, la = ft["geometry"]["coordinates"]
            partes.append(f'make sep clave="{la:.6f},{lo:.6f}"; out;'
                          f'is_in({la},{lo})->.a; area.a["boundary"="administrative"]["admin_level"~"^(6|7|8|9|10)$"]; out tags;'
                          f'way(around:300,{la},{lo})["highway"]["name"]; out tags geom;')
        js = consulta("\n".join(partes))
        actual = None
        for e in js["elements"]:
            if e["type"] == "sep":
                actual = e["tags"]["clave"]
                cache[actual] = {"elements": []}
            elif actual:
                cache[actual]["elements"].append(e)
        cache_p.write_text(json.dumps(cache), encoding="utf-8")
        print(f"lote {i // 5 + 1}: {len(lote)} puntos consultados", flush=True)
        time.sleep(5)
    for ft in gj["features"]:
        p = ft["properties"]
        lon, lat = ft["geometry"]["coordinates"]
        clave = f"{lat:.6f},{lon:.6f}"
        q = f"""[out:json][timeout:90];
is_in({lat},{lon})->.a;
area.a["boundary"="administrative"]["admin_level"~"^(6|7|8|9|10)$"];
out tags;
way(around:300,{lat},{lon})["highway"]["name"];
out tags geom;"""
        if clave in cache:
            js = cache[clave]
        else:
            js = consulta(q)
            cache[clave] = js
            cache_p.write_text(json.dumps(cache), encoding="utf-8")
            time.sleep(3)
        areas = [e["tags"] for e in js["elements"] if e["type"] == "area"]
        vias = [e for e in js["elements"] if e["type"] == "way"]
        # parroquia según OSM (el nivel más detallado que no sea el cantón)
        canton = sin_tildes(p["canton_dpa"])
        cand = sorted(areas, key=lambda t: -int(t.get("admin_level", 0)))
        parr_osm = ""
        for t in cand:
            nom = t.get("name", "")
            if int(t.get("admin_level", 0)) >= 7 and sin_tildes(nom) not in (canton, "canton " + canton):
                parr_osm = nom
                break
        objetivo = sin_tildes(p["parroquia_dpa"])
        nombres_admin = [sin_tildes(t.get("name", "")) for t in areas]
        if not parr_osm:
            val_parr = "Sin límite en OSM"
        elif any(objetivo.split(" (")[0] in n or n in objetivo for n in nombres_admin if n):
            val_parr = "Coincide"
        else:
            val_parr = "No coincide"
        # calles
        regs = CALLES.get(p.get("n_matriz", p["n"]), [])  # CALLES va por N.º de la matriz original
        detalle, dmins = [], []
        for rg in regs:
            ds = [(dist_m(lat, lon, v["geometry"]), v["tags"]["name"]) for v in vias
                  if re.search(rg, sin_tildes(v["tags"]["name"]))]
            if ds:
                d, nom = min(ds)
                dmins.append(d)
                detalle.append(f"{nom}: {d:.0f} m")
            else:
                dmins.append(None)
                detalle.append(f"«{rg.split('|')[0].strip(chr(92) + 'b')}»: no está a menos de 300 m")
        if not regs:
            val_calles = "Sin calles en la dirección"
        elif all(d is not None and d <= 60 for d in dmins):
            val_calles = "Coincide"
        elif any(d is not None and d <= 150 for d in dmins):
            val_calles = "Cerca"
        elif not vias:
            val_calles = "Sin datos OSM"
        else:
            val_calles = "No coincide"
        p.update(val_parroquia_osm=val_parr, parroquia_osm=parr_osm, val_calles=val_calles, calles_detalle="; ".join(detalle))
        salida.append({"n": p["n"], "ciudad": p["ciudad"], "parroquia_dpa": p["parroquia_dpa"], "tipo": p["tipo_parroquia"],
                       "coincide_poligono_dpa": p["coincide_dpa"], "parroquia_osm": parr_osm, "val_parroquia_osm": val_parr,
                       "direccion": p["direccion"], "val_calles": val_calles, "calles_detalle": "; ".join(detalle)})
        print(p["n"], p["ciudad"], "|", p["parroquia_dpa"], "->", parr_osm or "-", val_parr, "|", val_calles, "|", "; ".join(detalle), flush=True)
    gjp.write_text(json.dumps(gj, ensure_ascii=False, indent=1), encoding="utf-8")
    with open(base.parent / "01_auxiliares/validacion_parroquia_calles.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=list(salida[0].keys()))
        w.writeheader()
        w.writerows(salida)


if __name__ == "__main__":
    main(sys.argv[1])
