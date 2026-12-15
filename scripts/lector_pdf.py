"""Lector mínimo de PDF con la biblioteca estándar: texto de cada página, agrupado en filas (lo usa el script 17 con el SitRep)."""
import re
import zlib


def texto(ruta):
    with open(ruta, "rb") as fh:
        raw = fh.read()
    paginas = []
    objs = {}
    for m in re.finditer(rb'(\d+)\s+(\d+)\s+obj\b(.*?)\bendobj', raw, re.S):
        objs[int(m[1])] = m[3]

    def stream(b):
        i = b.find(b'stream')
        if i < 0: return None
        s = i + 6
        if b[s:s+2] == b'\r\n': s += 2
        elif b[s:s+1] in b'\r\n': s += 1
        d = b[s:b.rfind(b'endstream')]
        if b'FlateDecode' in b[:i]:
            try: d = zlib.decompressobj().decompress(d)
            except zlib.error: return None
        return d

    # objetos dentro de ObjStm
    for n, b in list(objs.items()):
        if b'/ObjStm' in b[:400]:
            d = stream(b)
            if not d: continue
            N = int(re.search(rb'/N\s+(\d+)', b)[1]); F = int(re.search(rb'/First\s+(\d+)', b)[1])
            h = list(map(int, d[:F].split()[:2 * N]))
            for k in range(N):
                a = F + h[2*k+1]; z = F + h[2*k+3] if k + 1 < N else len(d)
                objs.setdefault(h[2*k], d[a:z])

    def ref(b, key):
        m = re.search(rb'/' + key + rb'\s+(\d+)\s+0\s+R', b); return int(m[1]) if m else None
    def dic(b, key):  # diccionario en línea o referido
        m = re.search(rb'/' + key + rb'\s*<<', b)
        if m:
            i = m.end() - 2; n = 0; j = i
            while j < len(b):
                if b[j:j+2] == b'<<': n += 1; j += 2
                elif b[j:j+2] == b'>>':
                    n -= 1; j += 2
                    if n == 0: return b[i:j]
                else: j += 1
        r = ref(b, key)
        return objs.get(r, b'') if r else b''

    def cmap(b):
        t = {}
        r = ref(b, b'ToUnicode'); d = stream(objs[r]) if r in objs else None
        if not d: return t
        u = lambda h: bytes.fromhex(h.decode()).decode('utf-16-be', 'ignore')
        for blk in re.findall(rb'beginbfchar(.*?)endbfchar', d, re.S):
            for a, c in re.findall(rb'<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>', blk): t[int(a, 16)] = u(c)
        for blk in re.findall(rb'beginbfrange(.*?)endbfrange', d, re.S):
            for a, z, arr, c in re.findall(rb'<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:\[(.*?)\]|<([0-9A-Fa-f]+)>)', blk, re.S):
                a, z = int(a, 16), int(z, 16)
                if arr:
                    for k, c2 in enumerate(re.findall(rb'<([0-9A-Fa-f]+)>', arr)): t[a + k] = u(c2)
                else:
                    s = u(c)
                    for k in range(a, min(z, a + 65535) + 1): t[k] = s[:-1] + chr(ord(s[-1]) + k - a) if s else ''
        return t

    def anchos(b, cid):
        w = {}
        if cid:
            m = re.search(rb'/DescendantFonts\s*\[?\s*(\d+)\s+0\s+R', b); f = objs.get(int(m[1]), b'') if m else b''
            if f.strip().startswith(b'['): f = objs.get(int(re.search(rb'(\d+)\s+0\s+R', f)[1]), b'')
            m = re.search(rb'/W\s*\[', f); s = f[m.end():] if m else b''
            if not m:
                r = ref(f, b'W'); s = objs.get(r, b'').strip()[1:] if r else b''
            for a, arr, z, v in re.findall(rb'(\d+)\s*(?:\[([^\]]*)\]|\s(\d+)\s+([\d.]+))', s):
                if arr or not z:
                    for k, x in enumerate(arr.split()): w[int(a) + k] = float(x)
                else:
                    for k in range(int(a), min(int(z), int(a) + 5000) + 1): w[k] = float(v)
        else:
            m = re.search(rb'/FirstChar\s+(\d+)', b); m2 = re.search(rb'/Widths\s*\[([^\]]*)\]', b)
            if not m2 and ref(b, b'Widths'): m2 = re.search(rb'\[([^\]]*)\]', objs.get(ref(b, b'Widths'), b''))
            if m and m2:
                for k, x in enumerate(m2[1].split()): w[int(m[1]) + k] = float(x)
        return w
    F = {}
    def fuente(n):
        if n not in F:
            b = objs.get(n, b''); cid = b'/Type0' in b; F[n] = (cid, cmap(b), anchos(b, cid))
        return F[n]

    TOK = re.compile(rb'\((?:\\.|[^\\()]|\((?:\\.|[^\\()])*\))*\)|<[0-9A-Fa-f\s]*>|\[|\]|/[^\s/\[\]()<>]+|[-+]?\d*\.?\d+|[A-Za-z\'"*]+[0-9]?', re.S)
    ESC = {b'n': b'\n', b'r': b'\r', b't': b'\t', b'(': b'(', b')': b')', b'\\': b'\\'}
    def cad(t):
        if t[:1] == b'<': h = re.sub(rb'\s', b'', t[1:-1]); return bytes.fromhex((h + b'0' * (len(h) % 2)).decode())
        return re.sub(rb'\\([0-7]{1,3}|.)', lambda m: bytes([int(m[1], 8) & 255]) if m[1][:1].isdigit() else ESC.get(m[1], m[1]), t[1:-1], flags=re.S)
    mul = lambda a, b: (a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3], a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3], a[4]*b[0]+a[5]*b[2]+b[4], a[4]*b[1]+a[5]*b[3]+b[5])
    I = (1, 0, 0, 1, 0, 0)

    def correr(d, res, ctm, out, prof=0):
        fd = dic(res, b'Font'); xd = dic(res, b'XObject')
        fonts = {k: int(v) for k, v in re.findall(rb'/([^\s/<>]+)\s+(\d+)\s+0\s+R', fd)}
        xs = {k: int(v) for k, v in re.findall(rb'/([^\s/<>]+)\s+(\d+)\s+0\s+R', xd)}
        pila, ops, tm, tlm, f, sz, lead, arr = [], [], I, I, None, 1, 0, None
        def mostrar(partes):
            nonlocal tm
            if f is None: return
            cid, cm, w = f
            for p in partes:
                if isinstance(p, float): tm = mul((1, 0, 0, 1, -p / 1000 * sz, 0), tm); continue
                s = cad(p); cods = [int.from_bytes(s[i:i+2], 'big') for i in range(0, len(s), 2)] if cid else list(s)
                m = mul(tm, ctm); x0 = m[4]; tx = ''
                for c in cods:
                    tx += cm.get(c, '' if cid else bytes([c]).decode('cp1252', 'ignore')); tm = mul((1, 0, 0, 1, w.get(c, 500) / 1000 * sz, 0), tm)
                if tx: out.append((x0, m[5], mul(tm, ctm)[4], abs(m[3]) * sz or sz, tx))
        for t in TOK.findall(d):
            if t == b'[': arr = []; continue
            if t == b']': ops.append(arr); arr = None; continue
            if t[:1] in b'(<' or t[:1] == b'/' or re.fullmatch(rb'[-+]?\d*\.?\d+', t):
                v = float(t) if t[:1] not in b'(</' else t
                (ops if arr is None else arr).append(v); continue
            try:
                if t == b'q': pila.append(ctm)
                elif t == b'Q' and pila: ctm = pila.pop()
                elif t == b'cm': ctm = mul(tuple(ops[-6:]), ctm)
                elif t == b'BT': tm = tlm = I
                elif t == b'Tf': n = fonts.get(ops[-2][1:]); f = fuente(n) if n else None; sz = ops[-1]
                elif t == b'Tm': tm = tlm = tuple(ops[-6:])
                elif t in (b'Td', b'TD'):
                    tlm = tm = mul((1, 0, 0, 1, ops[-2], ops[-1]), tlm)
                    if t == b'TD': lead = -ops[-1]
                elif t == b'TL': lead = ops[-1]
                elif t == b'T*': tlm = tm = mul((1, 0, 0, 1, 0, -lead), tlm)
                elif t == b'Tj': mostrar([ops[-1]])
                elif t == b'TJ': mostrar(ops[-1])
                elif t == b'Do' and prof < 4:
                    b = objs.get(xs.get(ops[-1][1:]), b'')
                    if b'/Form' in b[:1500]:
                        m = re.search(rb'/Matrix\s*\[([^\]]*)\]', b); mt = tuple(map(float, m[1].split())) if m else I
                        correr(stream(b) or b'', dic(b, b'Resources') or res, mul(mt, ctm), out, prof + 1)
            except (IndexError, TypeError, ValueError): pass
            ops = []

    # páginas en orden del árbol
    def hojas(n, her=b''):
        b = objs.get(n, b''); r = dic(b, b'Resources') or her
        if re.search(rb'/Type\s*/Pages', b):
            for k in re.findall(rb'(\d+)\s+0\s+R', re.search(rb'/Kids\s*\[([^\]]*)\]', b)[1]): yield from hojas(int(k), r)
        else: yield n, b, r
    raiz = next(ref(b, b'Pages') for b in objs.values() if re.search(rb'/Type\s*/Catalog', b) and ref(b, b'Pages'))
    for i, (n, b, res) in enumerate(hojas(raiz), 1):
        m = re.search(rb'/Contents\s*(\[[^\]]*\]|\d+\s+0\s+R)', b); out = []
        d = b'\n'.join(stream(objs[int(k)]) or b'' for k in re.findall(rb'(\d+)\s+0\s+R', m[1])) if m else b''
        correr(d, res, I, out)
        filas, pag = [], []
        for o in sorted(out, key=lambda o: (-o[1], o[0])):
            if filas and abs(filas[-1][0] - o[1]) < 3: filas[-1][1].append(o)
            else: filas.append([o[1], [o]])
        for y, fs in filas:
            s, fin = '', None
            for x0, _, x1, a, tx in sorted(fs):
                if fin is not None: g = x0 - fin; s += ' | ' if g > 9 else ' ' if g > 1.2 else ''
                s += tx; fin = max(x1, fin or x1)
            if s.strip(): pag.append(s)
        paginas.append(pag)
    return paginas
