# Kits, agua y otros bienes de los centros de acopio desde el reporte MTDH_datos_riesgos_….xlsx (formato por kits, desde el 25/12/2026)
# Lee las hojas «Juntos ante El Niño…» y ubica cada tabla por sus columnas: centros de acopio de cada provincia, traslados entre centros
# (hoja propia desde el 27/12/2026, con lo que llegó y lo que falta), traslados por tipo de ayuda y cifras clave (totales nacionales y control)
# -> data/reporte_centros.csv, data/reporte_bienes.csv, data/reporte_traslados.csv y data/reporte_resumen.csv
# Uso: python -I scripts/21_reporte_juntos.py . <MTDH_datos_riesgos_….xlsx>
# Mientras existan esos archivos, index.html los usa en lugar de stock_centros.csv y bienes_centros.csv (API, script 18).
# Las cifras se copian tal como constan en el reporte; solo se validan los totales y se asigna el n.º oficial del centro.
# En reporte_centros.csv: ingresos, egresos, por_entregar, en_camino, por_recibir, stock_total, tras_recibidos y tras_enviados son KITS;
# Desde el corte 30/12/2026 17:02 el reporte suma a los kits los «conformados»: una estimación de 1 kit por cada 6 artículos sueltos de alimentación y aseo.
# Por provincia y por centro solo da ese total; la parte que consta como kit y la estimada van en reporte_resumen.csv (kits_constan, kits_armados, kits_estimados).
# agua_stock (envases) y otros_stock (unidades) van aparte porque el reporte no da sus movimientos por centro.
import csv, json, pathlib, re, sys, unicodedata, warnings
import openpyxl

HOJA, NACIONAL = 'Juntos ante El Niño · Provincia', 'Juntos ante El Niño'
NOM = {7: 'Riobamba (Dirección Provincial)', 9: 'Ambato (Mariano Castillo)', 10: 'Ambato (Pareja Diezcanseco)', 36: 'Quito Sur', 37: 'Quito Norte'}
# columna del reporte -> bien. «Kits de …» entra en Kits, «Agua» va sola y todo lo demás, aunque sea nuevo, en «Otros bienes» con el nombre del reporte
BIEN = {'Agua': 'Agua (envases)', 'Botas de caucho': 'Botas de caucho (pares)'}
CONOCIDOS = {'Agua', 'Kits de alimentación', 'Kits de vestimenta', 'Kits de aseo', 'Botas de caucho', 'Repelente', 'Menaje de cama', 'Mascotas', 'Pañales', 'Atención de emergencias', 'Juguetes', 'Toldos', 'Menaje de cocina'}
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

def tabla(hojas, que, piden, opcional=False):
    """Busca la tabla por sus columnas en todas las hojas «Juntos ante El Niño…»: así no importa si cambia de hoja, de lugar o de título."""
    cerca = None
    for h, R in hojas.items():
        for i, cab in enumerate(R):
            falta = [c for c in piden if c not in cab]
            if not falta:
                L = []
                for r in R[i + 1:]:
                    if not any(x is not None for x in r): break
                    L.append({c: v for c, v in zip(cab, r) if c})
                return L
            if len(falta) < len(piden) / 2 and (cerca is None or len(falta) < len(cerca[0])): cerca = (falta, h, cab)
    if opcional: print(f'  aviso, el reporte no trae la tabla de {que}.'); return []
    if cerca: raise SystemExit(f'El reporte cambió de formato: en la tabla de {que} (hoja «{cerca[1]}») falta la columna «{"», «".join(cerca[0])}». Columnas que trae: {", ".join(str(c) for c in cerca[2] if c)}.')
    raise SystemExit(f'El reporte cambió de formato: no está la tabla de {que}, con las columnas «{"», «".join(piden)}». Hojas que trae: {", ".join(hojas)}.')

def main():
    raiz = pathlib.Path(sys.argv[1]); warnings.filterwarnings('ignore')
    wb = openpyxl.load_workbook(sys.argv[2], data_only=True)
    H = {w.title: [list(r) for r in w.iter_rows(values_only=True)] for w in wb if w.title.startswith(NACIONAL)}
    if HOJA not in H: raise SystemExit(f'El reporte cambió de formato: no está la hoja «{HOJA}». Hojas que trae: {", ".join(H)}.')
    R = H[HOJA]
    d, m, a, hora = re.search(r'Corte (\d\d)/(\d\d)/(\d{4}), (\d\d:\d\d)', ' '.join(str(x) for r in R[:8] for x in r if x)).groups()
    centros = {f['properties']['n']: f['properties'] for f in json.loads((raiz / 'data/centros_acopio.geojson').read_text(encoding='utf-8-sig'))['features']}
    buscar = buscador(centros)
    ent = lambda v: 0 if v in (None, '—', '') else int(v)
    dpa = ('cod_prov', 'provincia_dpa', 'cod_canton', 'canton_dpa', 'cod_parroquia', 'parroquia_dpa', 'cod_poligono')
    col = {'ingresos': 'Recibidos', 'egresos': 'Entregados', 'por_entregar': 'Por entregar al corte', 'en_camino': 'Enviados a otro centro', 'por_recibir': 'Por recibir de otro centro', 'stock_total': 'Kits en stock'}

    # traslados: cuánto se envió, cuánto llegó y cuánto falta. En «bienes» cada kit cuenta como uno, igual que en el reporte
    T = []
    for r in tabla(H, 'traslados entre centros', ['Código', 'Centro de origen', 'Centro de destino', 'Despacho', 'Estado', 'Total de kits', 'Total de bienes enviados', 'Recibidos en destino', 'Por recibir', 'Detalle de la ayuda']):
        if str(r['Código']).startswith('Total'): continue
        o, de = (buscar(*(str(r[k]).split(' · ', 1) + [''])[:2]) for k in ('Centro de origen', 'Centro de destino')); f = r['Despacho']
        kits, env, rec, fal = (ent(r[k]) for k in ('Total de kits', 'Total de bienes enviados', 'Recibidos en destino', 'Por recibir'))
        est = r['Estado'] if r['Estado'] in ('En camino', 'Recibido en parte', 'Recibido') else 'Recibido' if not fal else 'Recibido en parte' if rec else 'En camino'
        if est != r['Estado']: print(f'  aviso, {r["Código"]}: estado nuevo en el reporte, «{r["Estado"]}». Va como «{est}».')
        if rec + fal != env: print(f'  aviso, {r["Código"]}: recibidos ({rec}) + por recibir ({fal}) no da lo enviado ({env}).')
        # «Lleva 276 envases de agua, 200 pares de botas y 3 kits» -> «276 envases de agua · 200 pares de botas · 3 kits»
        det = re.sub(r'(, | y )(?=\d)', ' · ', re.sub(r'^Lleva ', '', str(r['Detalle de la ayuda'] or '')).rstrip('.'))
        nom = lambda n: NOM.get(n, centros[n]['ciudad'])
        T.append({'codigo': r['Código'], 'fecha': f'{f:%Y-%m-%d}', 'n_origen': o, 'origen': nom(o), 'prov_origen': centros[o]['provincia_dpa'], 'n_destino': de, 'destino': nom(de), 'prov_destino': centros[de]['provincia_dpa'],
                  'kits': kits, 'kits_por_recibir': 0 if not fal or not kits else kits if not rec else fal if kits == env else None, 'enviados': env, 'recibidos': rec, 'por_recibir': fal, 'estado': est, 'detalle': det})
    recibio = {t['n_destino'] for t in T if t['recibidos']}

    # totales nacionales; los tres últimos resumen los traslados por tipo de ayuda
    clave = {r['Etapa']: r for r in tabla(H, 'cifras clave', ['Etapa', 'Agua (envases)', 'Otros bienes'])}
    KIT = next((k for k in ('Kits recibidos como kit', 'Kits') if k in next(iter(clave.values()))), None)
    if not KIT: raise SystemExit(f'El reporte cambió de formato: «Cifras clave» no trae la columna de kits. Columnas que trae: {", ".join(next(iter(clave.values())))}.')
    PARTES = ('Constan como kit', 'Armados en los centros', 'Kits conformados')
    conf = {r['Etapa']: r for r in tabla(H, 'kits con los conformados', ['Etapa', 'Total de kits', *PARTES])} if KIT != 'Kits' else {}
    res = []
    for etapa, corto in (('Recibidos', 'Recibidos'), ('Entregados a la población', 'Entregados'), ('En traslado entre centros de acopio', 'En traslado'), ('En stock', 'En stock')):
        if etapa not in clave: raise SystemExit(f'El reporte cambió de formato: en «Cifras clave» falta «{etapa}».')
        r = clave[etapa]; con = ent(r[KIT]); total_k, partes = con, (con, 0, 0)
        if conf:
            if etapa not in conf: raise SystemExit(f'El reporte cambió de formato: en «Kits… con los conformados» falta «{etapa}».')
            total_k, partes = ent(conf[etapa]['Total de kits']), tuple(ent(conf[etapa][k]) for k in PARTES)
            if partes[0] != con or sum(partes) != total_k: raise SystemExit(f'Los kits de «{etapa}» no cuadran: total {total_k}, partes {partes} y {con} en «Cifras clave».')
        res.append({'fecha_corte': f'{a}-{m}-{d}', 'hora_corte': hora, 'etapa': corto, 'kits': total_k, 'agua': ent(r['Agua (envases)']), 'articulos': ent(next((v for k, v in r.items() if 'rtículos' in k), 0)), 'otros': ent(r['Otros bienes']), 'kits_constan': partes[0], 'kits_armados': partes[1], 'kits_estimados': partes[2]})
    tipo = {r['Kits y demás ayuda']: r for r in tabla(H, 'traslados por tipo de ayuda', ['Kits y demás ayuda', 'Enviados', 'Recibidos en destino', 'Por recibir'], opcional=True)}
    if tipo:
        fila = lambda x: next((r for k, r in tipo.items() if x in k), {})
        for c, corto, k in (('Enviados', 'Traslados: enviado', 'enviados'), ('Recibidos en destino', 'Traslados: llegó', 'recibidos'), ('Por recibir', 'Traslados: falta', 'por_recibir')):
            x = {g: ent(fila(n).get(c)) for g, n in (('kits', 'Total de kits'), ('agua', 'Agua'), ('articulos', 'rtículos'), ('otros', 'Otros bienes'))}
            if sum(x.values()) != sum(t[k] for t in T): print(f'  aviso, «{c}» por tipo de ayuda ({sum(x.values())}) no coincide con el detalle de los traslados ({sum(t[k] for t in T)}).')
            res.append({'fecha_corte': f'{a}-{m}-{d}', 'hora_corte': hora, 'etapa': corto, **x, 'kits_constan': '', 'kits_armados': '', 'kits_estimados': ''})

    # centros: el reporte solo lista los que tienen movimiento; los demás quedan en 0
    C, B, total, nuevos = {}, [], None, []
    for r in tabla(H, 'centros de acopio de cada provincia', ['Provincia', 'Centro de acopio', '% del stock', 'Agua', *col.values()]):
        if str(r['Provincia']).startswith('Total'): total = r; continue
        n = buscar(r['Centro de acopio'], r['Provincia']); assert n not in C, r
        cols = list(r)[list(r).index('% del stock') + 1:]; nuevos = [k for k in cols if k not in CONOCIDOS]
        C[n] = r; por = [(grupo(k), BIEN.get(k, k), ent(r[k])) for k in cols]
        assert sum(v for g, _, v in por if g == 'Kits') == ent(r['Kits en stock']), r
        B += [{'n': n, 'tipo_bien': g, 'bien': b, 'stock_total': v} for g, b, v in por if v]
    # envío mixto recibido en parte: el reporte no dice cuántos de los que faltan son kits; se toma lo que el centro de origen aún tiene en camino
    for t in T:
        if t['kits_por_recibir'] is None:
            resto = ent(C.get(t['n_origen'], {}).get(col['en_camino'])) - sum(x['kits_por_recibir'] or 0 for x in T if x['n_origen'] == t['n_origen'])
            t['kits_por_recibir'] = max(0, min(resto, t['kits'], t['por_recibir']))
    S = []
    for n in sorted(centros):
        c = centros[n]; v = {k: ent(C.get(n, {}).get(x)) for k, x in col.items()}; mio = [t for t in T if n in (t['n_origen'], t['n_destino'])]
        suma = lambda lado, k: sum(t[k] for t in mio if t[lado] == n)
        for k, lado in (('en_camino', 'n_origen'), ('por_recibir', 'n_destino')):
            if v[k] != suma(lado, 'kits_por_recibir'): print(f'  aviso, centro {n}: «{col[k]}» dice {v[k]} kits y sus traslados suman {suma(lado, "kits_por_recibir")}.')
        lle, env = suma('n_destino', 'kits') - suma('n_destino', 'kits_por_recibir'), suma('n_origen', 'kits'); stock = lambda g: sum(b['stock_total'] for b in B if b['n'] == n and b['tipo_bien'] == g)
        S.append({'fecha_corte': f'{a}-{m}-{d}', 'hora_corte': hora, 'n': n, 'codigo': f'PD26-{n:03d}', 'centro': NOM.get(n, c['ciudad']), **{k: c[k] for k in dpa}, **v, 'tras_recibidos': lle, 'tras_enviados': env,
                  'agua_stock': stock('Agua'), 'otros_stock': stock('Otros bienes'), 'recibio': int(n in recibio)})
        dif = v['ingresos'] + lle - v['egresos'] - env - v['por_entregar'] - v['stock_total']
        if dif: print(f'  aviso, centro {n} ({S[-1]["centro"]}): recibidos + llegados − entregados − por entregar − enviados no da el stock de kits (diferencia: {dif}){"; los artículos que salen sueltos no se cuentan como kits enviados" if conf else ""}')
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
    for r in res: print('  ', r['etapa'], r['kits'], r['agua'], r['articulos'], r['otros'], '| constan, armados, estimados:', r['kits_constan'], r['kits_armados'], r['kits_estimados'])
    print('  asignación:', {f"{r['Provincia']} / {r['Centro de acopio']}": n for n, r in sorted(C.items())})

if __name__ == '__main__': main()