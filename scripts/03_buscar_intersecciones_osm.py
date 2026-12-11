"""Busca en OpenStreetMap (Overpass) la intersección de dos calles dentro de una ciudad.

Sirve para los centros cuyo enlace de Google Maps no existe, no trae coordenadas o apunta a otro lugar.
Uso: python -I 03_buscar_intersecciones_osm.py <salida.csv>
"""
import csv
import json
import sys
import time
import urllib.parse
import urllib.request

# id, centro aproximado de la ciudad (lat, lon), regex calle A, regex calle B
BUSQUEDAS = [
    ("AZU-01 Cuenca", (-2.90, -79.01), "Remigio Crespo", "Los R[ií]os"),
    ("CHI-03 Riobamba", (-1.67, -78.65), "Palmeras", "Jun[ií]n"),
    ("ORO-03 Pasaje", (-3.33, -79.81), "Eloy Alfaro", "Olmedo"),
    ("ORE-01 Coca", (-0.466, -76.987), "Enrique Castillo", "^(Calle )?Quito"),
    ("CAN-01 Azogues", (-2.74, -78.848), "Luis Cordero", "Solano"),
    ("CAN-01b Azogues", (-2.74, -78.848), "Luis Cordero", "Serrano"),
    ("CAN-02a La Troncal", (-2.42, -79.34), "Zafrero", "Manuel J"),
    ("CAN-02b La Troncal", (-2.42, -79.34), "Zafrero", "Iglesias"),
    ("IMB-03 Cotacachi", (0.301, -78.266), "24 de Mayo", "Salinas"),
    ("IMB-04 Atuntaqui", (0.333, -78.214), "Arturo P[eé]rez", "Julio Miguel"),
    ("SUC-01 Lago Agrio", (0.087, -76.885), "", ""),
]
URL = "https://overpass-api.de/api/interpreter"


ESPEJOS = [URL, "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"]


def consulta(q):
    data = urllib.parse.urlencode({"data": q}).encode()
    ult = None
    for intento in range(6):  # reintenta rotando servidores (502/504 frecuentes)
        req = urllib.request.Request(ESPEJOS[intento % len(ESPEJOS)], data=data,
                                     headers={"User-Agent": "geoportal-centros-acopio/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001
            ult = e
            time.sleep(4)
    raise ult


def main(sal):
    filas = []
    solo = sys.argv[2] if len(sys.argv) > 2 else ""  # opcional: repetir solo los id que contengan este texto
    for ident, (la, lo), a, b in BUSQUEDAS:
        if not a or solo not in ident:
            continue
        d = 0.05
        bb = f"{la-d},{lo-d},{la+d},{lo+d}"
        q = f"""[out:json][timeout:60];
way["highway"]["name"~"{a}",i]({bb})->.a;
way["highway"]["name"~"{b}",i]({bb})->.b;
node(w.a)->.na; node(w.b)->.nb;
node.na.nb;
out;
.a out tags; .b out tags;"""
        try:
            js = consulta(q)
        except Exception as e:  # noqa: BLE001
            print(ident, "ERROR", e)
            filas.append({"id": ident, "lat": "", "lon": "", "nota": f"error {e}"})
            continue
        nodos = [e for e in js["elements"] if e["type"] == "node"]
        nombres = sorted({e["tags"].get("name") for e in js["elements"] if e["type"] == "way"})
        if nodos:
            lat = sum(n["lat"] for n in nodos) / len(nodos)
            lon = sum(n["lon"] for n in nodos) / len(nodos)
            nota = f"{len(nodos)} nodo(s) comunes; calles: {'; '.join(nombres)}"
        else:
            lat = lon = ""
            nota = f"sin cruce; calles halladas: {'; '.join(nombres)}"
        print(ident, lat, lon, nota)
        filas.append({"id": ident, "lat": lat, "lon": lon, "nota": nota})
        time.sleep(2)
    with open(sal, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["id", "lat", "lon", "nota"])
        w.writeheader()
        w.writerows(filas)


if __name__ == "__main__":
    main(sys.argv[1])
