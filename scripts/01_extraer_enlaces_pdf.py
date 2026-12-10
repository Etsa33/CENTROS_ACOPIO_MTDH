"""Extrae los enlaces (anotaciones /URI) del PDF de puntos de donación, con página y posición.

Uso: python -I 01_extraer_enlaces_pdf.py <pdf> <salida.csv>
No depende de librerías externas: lee los objetos del PDF (también dentro de object streams).
"""
import csv
import re
import sys
import zlib


def objetos(raw):
    """Devuelve {num: bytes} con todos los objetos, incluidos los de object streams."""
    objs = {}
    for m in re.finditer(rb"(\d+)\s+0\s+obj(.*?)endobj", raw, re.S):
        objs[int(m.group(1))] = m.group(2)
    for num, body in list(objs.items()):
        if b"/ObjStm" not in body:
            continue
        sm = re.search(rb"stream\r?\n(.*?)\r?\nendstream", body, re.S)
        if not sm:
            continue
        try:
            data = zlib.decompress(sm.group(1))
        except zlib.error:
            continue
        n = int(re.search(rb"/N\s+(\d+)", body).group(1))
        first = int(re.search(rb"/First\s+(\d+)", body).group(1))
        head = data[:first].split()
        pares = [(int(head[i]), int(head[i + 1])) for i in range(0, 2 * n, 2)]
        for k, (onum, off) in enumerate(pares):
            fin = pares[k + 1][1] if k + 1 < n else len(data) - first
            objs[onum] = data[first + off:first + fin]
    return objs


def main(pdf, salida):
    raw = open(pdf, "rb").read()
    objs = objetos(raw)
    # páginas en orden (siguiendo /Kids desde el /Pages raíz)
    raiz = next(n for n, b in objs.items() if re.search(rb"/Type\s*/Pages", b) and b"/Parent" not in b)

    def hojas(n):
        b = objs[n]
        if re.search(rb"/Type\s*/Page\b", b) and not re.search(rb"/Type\s*/Pages", b):
            return [n]
        kids = re.search(rb"/Kids\s*\[(.*?)\]", b, re.S).group(1)
        out = []
        for k in re.findall(rb"(\d+)\s+0\s+R", kids):
            out += hojas(int(k))
        return out

    paginas = hojas(raiz)
    filas = []
    for ip, pn in enumerate(paginas, 1):
        b = objs[pn]
        am = re.search(rb"/Annots\s*(\[(.*?)\]|(\d+)\s+0\s+R)", b, re.S)
        if not am:
            continue
        lista = am.group(2) if am.group(2) is not None else objs[int(am.group(3))]
        for a in re.findall(rb"(\d+)\s+0\s+R", lista):
            ab = objs.get(int(a), b"")
            rect = re.search(rb"/Rect\s*\[([^\]]*)\]", ab)
            uri = re.search(rb"/URI\s*\((.*?)\)\s*[/>]", ab, re.S)
            if not uri:
                ref = re.search(rb"/A\s+(\d+)\s+0\s+R", ab)
                if ref:
                    uri = re.search(rb"/URI\s*\((.*?)\)\s*[/>]", objs.get(int(ref.group(1)), b""), re.S)
            if not uri:
                continue
            r = [round(float(x), 1) for x in rect.group(1).split()] if rect else []
            u = uri.group(1).replace(rb"\(", b"(").replace(rb"\)", b")").replace(b"\\\\", b"\\").decode("latin-1")
            filas.append({"pagina": ip, "x0": r[0] if r else "", "y0": r[1] if r else "",
                          "x1": r[2] if r else "", "y1": r[3] if r else "", "uri": u})
    # orden de lectura: página, de arriba hacia abajo
    filas.sort(key=lambda f: (f["pagina"], -(f["y1"] or 0), f["x0"] or 0))
    with open(salida, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(filas[0].keys()))
        w.writeheader()
        w.writerows(filas)
    print(f"{len(filas)} enlaces en {len(paginas)} páginas -> {salida}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
