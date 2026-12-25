# Kits, agua y otros bienes de los centros de acopio desde el reporte MTDH_datos_riesgos_….xlsx (formato por kits, desde el 25/12/2026)
# hoja «Juntos ante El Niño · Provincia»: «Centros de acopio de cada provincia» y «Traslados entre centros de acopio»
# hoja «Juntos ante El Niño»: «Cifras clave» y «Stock y entregas por categoría» (totales nacionales y control)
# -> data/reporte_centros.csv, data/reporte_bienes.csv, data/reporte_traslados.csv y data/reporte_resumen.csv
# Uso: python -I scripts/21_reporte_juntos.py . <MTDH_datos_riesgos_….xlsx>
# Mientras existan esos archivos, index.html los usa en lugar de stock_centros.csv y bienes_centros.csv (API, script 18).
# Las cifras se copian tal como constan en el reporte; solo se validan los totales y se asigna el n.º oficial del centro.
# En reporte_centros.csv: ingresos, egresos, por_entregar, en_camino, por_recibir, stock_total, tras_recibidos y tras_enviados son KITS;
# agua_stock (envases) y otros_stock (unidades) van aparte porque el reporte no da sus movimientos por centro.
import csv, json, pathlib, re, sys, unicodedata, warnings
import openpyxl

HOJA, NACIONAL = 'Juntos ante El Niño · Provincia', 'Juntos ante El Niño'
NOM = {7: 'Riobamba (Dirección Provincial)', 9: 'Ambato (Mariano Castillo)', 10: 'Ambato (Pareja Diezcanseco)', 36: 'Quito Sur', 37: 'Quito Norte'}
# columna del reporte -> bien. «Kits de …» entra en Kits, «Agua» va sola y todo lo demás, aunque sea nuevo, en «Otros bienes» con el nombre del reporte
BIEN = {'Agua': 'Agua (envases)', 'Botas de caucho': 'Botas de caucho (pares)'}
CONOCIDOS = {'Agua', 'Kits de alimentación', 'Kits de vestimenta', 'Kits de aseo', 'Botas de caucho', 'Repelente', 'Menaje de cama', 'Mascotas', 'Atención de emergencias', 'Juguetes', 'Toldos', 'Menaje de cocina'}
grupo = lambda k: 'Kits' if k.lower().startswith('kit') else 'Agua' if k == 'Agua' else 'Otros bienes'
ORDEN = ['Kits', 'Agua', 'Otros bienes']
# nombre del centro en el aplicativo -> n.º oficial
CENTROS = """1 Azuay - Cuenca|2 Distrito Tipo A Gualaceo - Gualaceo|3 Distrito Tipo A Gualaceo - Paute|4 Bolívar - Guaranda|5 Chimborazo - Riobamba (Gobernación de Chimborazo, calle Primera Constituyente y 5 de Junio)
6 Chimborazo - Riobamba (Plaza Alfaro, Av. Daniel León Borja y Pasaje Espectador)|7 Chimborazo - Riobamba (Dirección Provincial del MTDH, calle Palmeras y Junín)|8 Cotopaxi - Latacunga
9 Tungurahua - Ambato (Calle Mariano Castillo y Antonio José de Sucre (Gobernación de Tungurahua))|10 Tungurahua - Ambato (Pareja Diezcanseco entre Noboa y Caamaño)|11 Esmeraldas|12 Distrito Tipo B San Lorenzo - San Lorenzo
13 Guayas - Guayaquil|14 Distrito Tipo A Guayaquil Centro-Sur - Guayaquil|15 Distrito Tipo B Durán - Durán|16 Distrito Tipo A Salitre - Nobol|17 Distrito Tipo A Milagro - Milagro|18 Distrito Tipo A El Empalme - El Empalme
19 Santo Domingo de los Tsáchilas - Santo Domingo|20 El Oro - Machala|21 El Oro - El Guabo|22 El Oro - Pasaje|23 El Oro - Huaquillas|24 Distrito Tipo A Piñas - Santa Rosa|25 Distrito Tipo A Piñas - Piñas
26 Dirección Provincial de Loja - Loja|27 Distrito Tipo A Calvas - Calvas|28 Dirección Provincial - Babahoyo|29 Distrito Tipo A Quevedo - Quevedo|30 Morona Santiago - Huamboya|31 Zamora Chinchipe - Yantzaza|32 Napo - Tena
33 Orellana - Francisco de Orellana|34 Pastaza - Puyo|35 Pichincha - Quito|36 Distrito Tipo B Quito Sur - Quito|37 Distrito Tipo B Quito Norte - Quito|38 Cañar - Azogues|39 Cañar - La Troncal
40 Carchi - Tulcán (Barrio El Bosque, Av. Los Álamos y Los Olivos)|41 Carchi - Tulcán (Fuera de la CACET, calles Bolívar y Atahualpa)|42 Carchi - Tulcán (Fuera del ECU 911, Av. Veintimilla)|43 Sucumbíos - Lago Agrio|44 Santa Elena - Salinas
45 Imbabura - Ibarra (Calles Quito y 13 de Abril, diagonal a la Policía Judicial)|46 Imbabura - Ibarra (CDI Dr. Luis Jaramillo Pérez, calle Borrero y Rocafuerte (esquina))|47 Imbabura - Otavalo|48 Imbabura - Cotacachi|49 Imbabura - Antonio Ante
50 Manabí - Portoviejo|51 Distrito Tipo A Jama - Bahía de Caráquez|52 Distrito Tipo A Chone - Chone|53 Distrito Tipo A Manta - Manta"""
ALIAS = {'Ibarra': 45}  # el reporte abrevia «Ibarra» si solo un centro tiene bienes: es el 45 (mismo stock de agua en la API, 24/12/2026)

norm = lambda s: re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in unicodedata.normalize('NFD', str(s).lower()) if not unicodedata.combining(c))).strip()
NOMBRES = {int(x.split(' ', 1)[0]): x.split(' ', 1)[1] for l in CENTROS.splitlines() for x in l.split('|')}

def formas(n, prov):
    """Maneras en que el reporte escribe un centro: completo, sin la provincia, «Distrito (Ciudad)», y con la dirección cortada."""
    t = NOMBRES[n]; F = {t}
    if ' - ' in t:
        a, b = t.split(' - ', 1)
        # distrito: su nombre solo vale para el centro de la misma ciudad («Distrito Tipo A Piñas» es Piñas, no Santa Rosa)
        F |= {b} if norm(a) == norm(prov) else {f'{a} ({b})'} | ({a} if norm(b) in norm(a) else set())
    F |= {f'{x} ({prov})' for x in list(F)}
    if norm(prov) == norm(t.split(' - ')[0]): F.add(prov)
    return {norm(x) for x in F}

def buscador(centros):
    F = {n: formas(n, c['provincia_dpa']) for n, c in centros.items()}
    def buscar(nombre, prov=''):
        if nombre in ALIAS: return ALIAS[nombre]
        k = norm(nombre); C = [n for n in centros if not prov or norm(centros[n]['provincia_dpa']) == norm(prov)]
        h = [n for n in C if k == norm(NOMBRES[n])] or [n for n in C if k in F[n]]
        if len(h) != 1: h = [n for n in C if any(f.startswith(k + ' ') for f in F[n])]  # dirección cortada
        if len(h) != 1: raise SystemExit(f'Centro sin identificar en el reporte: «{nombre}» ({prov or "traslado"}): candidatos {h}. Agréguelo a ALIAS.')
        return h[0]
    return buscar

def tabla(R, tit, piden):
    i = next((i for i, r in enumerate(R) if tit in r), None)
    if i is None: raise SystemExit(f'El reporte cambió de formato: no está la tabla «{tit}».')
    cab = R[i + 1]; L = []; falta = [c for c in piden if c not in cab]
    if falta: raise SystemExit(f'El reporte cambió de formato: en «{tit}» falta la columna «{"», «".join(falta)}». Columnas que trae: {", ".join(str(c) for c in cab if c)}.')
    for r in R[i + 2:]:
        if not any(x is not None for x in r): break
        L.append({c: v for c, v in zip(cab, r) if c})
    return L

def main():
    raiz = pathlib.Path(sys.argv[1]); warnings.filterwarnings('ignore')
    wb = openpyxl.load_workbook(sys.argv[2], data_only=True)
    R, N = ([list(r) for r in wb[h].iter_rows(values_only=True)] for h in (HOJA, NACIONAL))
    d, m, a, hora = re.search(r'Corte (\d\d)/(\d\d)/(\d{4}), (\d\d:\d\d)', ' '.join(str(x) for r in R[:8] for x in r if x)).groups()
    centros = {f['properties']['n']: f['properties'] for f in json.loads((raiz / 'data/centros_acopio.geojson').read_text(encoding='utf-8-sig'))['features']}
    buscar = buscador(centros)
    ent = lambda v: 0 if v in (None, '—', '') else int(v)
    dpa = ('cod_prov', 'provincia_dpa', 'cod_canton', 'canton_dpa', 'cod_parroquia', 'parroquia_dpa', 'cod_poligono')
    col = {'ingresos': 'Recibidos', 'egresos': 'Entregados', 'por_entregar': 'Por entregar al corte', 'en_camino': 'Enviados a otro centro', 'por_recibir': 'Por recibir de otro centro', 'stock_total': 'Kits en stock'}

    # traslados: «Kits» cuenta solo kits; el detalle trae además el agua y los otros bienes
    T, lleva = [], []
    for r in tabla(R, 'Traslados entre centros de acopio', ['Código', 'Centro de origen', 'Centro de destino', 'Despacho', 'Kits', 'Estado', 'Detalle de la ayuda']):
        o, de = buscar(r['Centro de origen']), buscar(r['Centro de destino']); f = r['Despacho']; det = str(r['Detalle de la ayuda'] or '')
        assert r['Estado'] in ('En camino', 'Recibido'), r
        cant = {x.rsplit(' ', 1)[0]: int(x.rsplit(' ', 1)[1].replace('.', '')) for x in det.split(' · ') if re.search(r' [\d.]+$', x)}
        assert sum(v for k, v in cant.items() if grupo(k) == 'Kits') == ent(r['Kits']), r
        nom = lambda n: NOM.get(n, centros[n]['ciudad']); lleva.append((de, r['Estado'], cant))
        T.append({'codigo': r['Código'], 'fecha': f'{f:%Y-%m-%d}', 'n_origen': o, 'origen': nom(o), 'prov_origen': centros[o]['provincia_dpa'], 'n_destino': de, 'destino': nom(de), 'prov_destino': centros[de]['provincia_dpa'],
                  'kits': ent(r['Kits']), 'estado': r['Estado'], 'detalle': det})

    # totales nacionales
    clave = {r['Etapa']: r for r in tabla(N, 'Cifras clave', ['Etapa', 'Kits', 'Agua (envases)', 'Otros bienes'])}
    res = []
    for etapa, corto in (('Recibidos', 'Recibidos'), ('Entregados a la población', 'Entregados'), ('En traslado entre centros de acopio', 'En traslado'), ('En stock', 'En stock')):
        if etapa not in clave: raise SystemExit(f'El reporte cambió de formato: en «Cifras clave» falta «{etapa}».')
        r = clave[etapa]; res.append({'fecha_corte': f'{a}-{m}-{d}', 'hora_corte': hora, 'etapa': corto, 'kits': ent(r['Kits']), 'agua': ent(r['Agua (envases)']), 'otros': ent(r['Otros bienes'])})

    # centros que ya recibieron: destino de un traslado recibido, o de uno en camino que llegó en parte. Lo segundo se sabe cuando un bien
    # tiene menos cantidad «En traslado» que la despachada y todos los envíos en camino que lo llevan van al mismo centro
    recibio = {de for de, e, _ in lleva if e == 'Recibido'}
    for r in tabla(N, 'Stock y entregas por categoría', ['Categoría', 'En traslado entre centros', 'En stock']):
        k = re.sub(r' \(.*\)$', '', r['Categoría']); S = [(de, c[k]) for de, e, c in lleva if e == 'En camino' and k in c]
        if S and len({de for de, _ in S}) == 1 and ent(r['En traslado entre centros']) < sum(v for _, v in S): recibio.add(S[0][0])

    # centros: el reporte solo lista los que tienen movimiento; los demás quedan en 0
    C, B, total, nuevos = {}, [], None, []
    for r in tabla(R, 'Centros de acopio de cada provincia', ['Provincia', 'Centro de acopio', '% del stock', 'Agua', *col.values()]):
        if str(r['Provincia']).startswith('Total'): total = r; continue
        n = buscar(r['Centro de acopio'], r['Provincia']); assert n not in C, r
        cols = list(r)[list(r).index('% del stock') + 1:]; nuevos = [k for k in cols if k not in CONOCIDOS]
        C[n] = r; por = [(grupo(k), BIEN.get(k, k), ent(r[k])) for k in cols]
        assert sum(v for g, _, v in por if g == 'Kits') == ent(r['Kits en stock']), r
        B += [{'n': n, 'tipo_bien': g, 'bien': b, 'stock_total': v} for g, b, v in por if v]
    S = []
    for n in sorted(centros):
        c = centros[n]; v = {k: ent(C.get(n, {}).get(x)) for k, x in col.items()}; mio = [t for t in T if n in (t['n_origen'], t['n_destino'])]
        suma = lambda lado, *e: sum(t['kits'] for t in mio if t[lado] == n and t['estado'] in e)
        assert v['en_camino'] == suma('n_origen', 'En camino') and v['por_recibir'] == suma('n_destino', 'En camino'), (n, v)
        lle, env = suma('n_destino', 'Recibido'), suma('n_origen', 'Recibido', 'En camino'); stock = lambda g: sum(b['stock_total'] for b in B if b['n'] == n and b['tipo_bien'] == g)
        S.append({'fecha_corte': f'{a}-{m}-{d}', 'hora_corte': hora, 'n': n, 'codigo': f'PD26-{n:03d}', 'centro': NOM.get(n, c['ciudad']), **{k: c[k] for k in dpa}, **v, 'tras_recibidos': lle, 'tras_enviados': env,
                  'agua_stock': stock('Agua'), 'otros_stock': stock('Otros bienes'), 'recibio': int(n in recibio)})
        dif = v['ingresos'] + lle - v['egresos'] - env - v['por_entregar'] - v['stock_total']
        if dif: print(f'  aviso, centro {n} ({S[-1]["centro"]}): recibidos + llegados − entregados − por entregar − enviados no da el stock de kits (diferencia: {dif})')
    for k, x in col.items(): assert sum(s[k] for s in S) == ent(total[x]), (k, total[x])
    for k, x, y in (('ingresos', 'Recibidos', 'kits'), ('egresos', 'Entregados', 'kits'), ('en_camino', 'En traslado', 'kits'), ('stock_total', 'En stock', 'kits'), ('agua_stock', 'En stock', 'agua'), ('otros_stock', 'En stock', 'otros')):
        v = next(r[y] for r in res if r['etapa'] == x)
        if sum(s[k] for s in S) != v: raise SystemExit(f'Las dos hojas del reporte no coinciden en {y}, «{x}»: {sum(s[k] for s in S)} por centro y {v} en «Cifras clave».')
    for k in nuevos: print(f'  aviso, bien nuevo en el reporte: «{k}» ({ent(total[k])}). Va en «{grupo(k)}».')
    B.sort(key=lambda b: (b['n'], ORDEN.index(b['tipo_bien']), b['bien']))
    for nombre, L in (('reporte_centros', S), ('reporte_bienes', B), ('reporte_traslados', T), ('reporte_resumen', res)):
        with open(raiz / f'data/{nombre}.csv', 'w', encoding='utf-8', newline='') as h:
            w = csv.DictWriter(h, L[0]); w.writeheader(); w.writerows(L)
    print('corte', S[0]['fecha_corte'], hora, {k: sum(s[k] for s in S) for k in (*col, 'agua_stock', 'otros_stock')}, 'traslados', len(T), 'recibieron', sorted(recibio))
    for r in res: print('  ', r['etapa'], r['kits'], r['agua'], r['otros'])
    print('  asignación:', {f"{r['Provincia']} / {r['Centro de acopio']}": n for n, r in sorted(C.items())})

if __name__ == '__main__': main()