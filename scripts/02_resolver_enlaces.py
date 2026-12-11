"""Resuelve los enlaces cortos de Google Maps (maps.app.goo.gl, goo.gl, share.google) y saca coordenadas.

Uso: python -I 02_resolver_enlaces.py <enlaces_pdf.csv> <salida.csv>
Para cada enlace único sigue las redirecciones y busca coordenadas en la URL final,
en este orden de preferencia: !3d<lat>!4d<lon> (el lugar marcado), q=/destination=<lat>,<lon>,
/search/<lat>,<lon>, y @<lat>,<lon> (centro de la vista: menos preciso).
"""
import csv
import re
import sys
import time
import urllib.parse
import urllib.request

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}


def seguir(url):
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            final = r.geturl()
            cuerpo = r.read(400000).decode("utf-8", "ignore") if "google" in final else ""
            return final, cuerpo
    except Exception as e:  # noqa: BLE001
        return f"ERROR: {e}", ""


def coords(url, cuerpo=""):
    u = urllib.parse.unquote(url)
    pats = [
        ("lugar (!3d!4d)", r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)"),
        ("consulta (q=)", r"[?&](?:q|query|destination)=(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)"),
        ("busqueda", r"/search/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)"),
        ("lugar (/place/lat,lon)", r"/place/(-?\d+\.\d+),(-?\d+\.\d+)"),
        ("vista (@)", r"@(-?\d+\.\d+),(-?\d+\.\d+)"),
    ]
    for nombre, p in pats:
        m = re.findall(p, u)
        if m:
            lat, lon = m[-1] if nombre.startswith("lugar (!3d") else m[0]
            return float(lat), float(lon), nombre
    if cuerpo:  # página de lugar: la vista inicial viene en el HTML
        m = re.search(r"center=(-?\d+\.\d+)%2C(-?\d+\.\d+)", cuerpo) or re.search(
            r"\[\[\[\d+(?:\.\d+)?,(-?\d+\.\d+),(-?\d+\.\d+)\]", cuerpo)
        if m:
            a, b = float(m.group(1)), float(m.group(2))
            lat, lon = (a, b) if abs(a) < 6 else (b, a)
            return lat, lon, "html de la página"
    return None, None, "sin coordenadas"


def main(ent, sal):
    unicos = []
    for f in csv.DictReader(open(ent, encoding="utf-8")):
        if f["uri"] not in unicos:
            unicos.append(f["uri"])
    filas = []
    for i, u in enumerate(unicos, 1):
        corto = re.match(r"https?://(maps\.app\.goo\.gl|goo\.gl|share\.google)/", u)
        final, cuerpo = seguir(u) if corto else (u, "")
        lat, lon, metodo = coords(final, cuerpo)
        filas.append({"n_enlace": i, "uri": u, "url_final": final, "lat": lat, "lon": lon, "metodo": metodo})
        print(i, metodo, lat, lon, final[:110])
        if corto:
            time.sleep(0.6)
    with open(sal, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(filas[0].keys()))
        w.writeheader()
        w.writerows(filas)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
