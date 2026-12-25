# Bienes y traslados de los centros de acopio desde el reporte MTDH_datos_riesgos_….xlsx,
# hoja «Juntos ante El Niño · Provincia», tablas «Centros de acopio de cada provincia» y «Traslados entre centros de acopio»
# -> data/reporte_centros.csv, data/reporte_bienes.csv y data/reporte_traslados.csv
# Uso: python -I scripts/21_reporte_juntos.py . <MTDH_datos_riesgos_….xlsx>
# Mientras existan esos archivos, index.html los usa en lugar de stock_centros.csv y bienes_centros.csv (API, script 18).
# Las cifras se copian tal como constan en el reporte; solo se validan los totales y se asigna el n.º oficial del centro.
import csv, json, pathlib, re, sys, unicodedata, warnings
import openpyxl

HOJA = 'Juntos ante El Niño · Provincia'
NOM = {7: 'Riobamba (Dirección Provincial)', 9: 'Ambato (Mariano Castillo)', 10: 'Ambato (Pareja Diezcanseco)', 36: 'Quito Sur', 37: 'Quito Norte'}
# columna del reporte -> (grupo del mapa, bien). Una columna que no esté aquí entra en «Otros» con el nombre del reporte y se avisa
TIPOS = {'Agua': ('Agua', 'Agua (envases)'), 'Kits de alimentos': ('Kits de alimentos', 'Kits de alimentos'), 'Alimentación': ('Alimentos no perecibles', 'Alimentos'),
         'Vestimenta': ('Vestimenta', 'Ropa, calzado y kits de vestimenta'), 'Botas de caucho': ('Vestimenta', 'Botas de caucho'), 'Menaje de cama': ('Enseres de cama', 'Menaje de cama'),
         'Aseo': ('Aseo', 'Aseo personal'), 'Aseo del hogar': ('Aseo', 'Aseo del hogar'), 'Juguetes': ('Juguetes', 'Juguetes'), 'Toldos': ('Toldos', 'Toldos'),
         'Repelente': ('Otros', 'Repelente'), 'Atención de emergencias': ('Otros', 'Atención de emergencias'), 'Menaje de cocina': ('Otros', 'Menaje de cocina'), 'Mascotas': ('Otros', 'Mascotas')}
ORDEN = ['Agua', 'Kits de alimentos', 'Alimentos no perecibles', 'Vestimenta', 'Enseres de cama', 'Aseo', 'Juguetes', 'Toldos', 'Otros']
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

def main():
    raiz = pathlib.Path(sys.argv[1]); warnings.filterwarnings('ignore')
    R = [list(r) for r in openpyxl.load_workbook(sys.argv[2], data_only=True)[HOJA].iter_rows(values_only=True)]
    d, m, a, hora = re.search(r'Corte (\d\d)/(\d\d)/(\d{4}), (\d\d:\d\d)', ' '.join(str(x) for r in R[:8] for x in r if x)).groups()
    centros = {f['properties']['n']: f['properties'] for f in json.loads((raiz / 'data/centros_acopio.geojson').read_text(encoding='utf-8-sig'))['features']}
    buscar = buscador(centros)
    def tabla(tit):
        i = next(i for i, r in enumerate(R) if tit in r); cab = R[i + 1]; L = []
        for r in R[i + 2:]:
            if not any(x is not None for x in r): break
            L.append({c: v for c, v in zip(cab, r) if c})
        return L
    ent = lambda v: 0 if v in (None, '—', '') else int(v)
    dpa = ('cod_prov', 'provincia_dpa', 'cod_canton', 'canton_dpa', 'cod_parroquia', 'parroquia_dpa', 'cod_poligono')

    # traslados: «Por recibir» es lo que falta llegar
    T = []
    for r in tabla('Traslados entre centros de acopio'):
        o, de = buscar(r['Centro de origen']), buscar(r['Centro de destino']); f = r['Despacho']
        det, _, sin = r['Bienes por tipo'].partition(' · Por recibir en destino · ')
        assert r['Estado'] in ('En camino', 'Recibido') and (ent(r['Por recibir']) > 0) == (r['Estado'] == 'En camino') and ent(r['Por recibir']) <= ent(r['Bienes']), r
        assert sum(int(x.rsplit(' ', 1)[1].replace('.', '')) for x in det.split(' · ')) == ent(r['Bienes']), r
        nom = lambda n: NOM.get(n, centros[n]['ciudad'])
        T.append({'codigo': r['Código'], 'fecha': f'{f:%Y-%m-%d}', 'n_origen': o, 'origen': nom(o), 'prov_origen': centros[o]['provincia_dpa'], 'n_destino': de, 'destino': nom(de), 'prov_destino': centros[de]['provincia_dpa'],
                  'bienes': ent(r['Bienes']), 'por_recibir': ent(r['Por recibir']), 'estado': r['Estado'], 'detalle': det, 'sin_conteo': sin})
    # centros: el reporte solo lista los que tienen movimiento; los demás quedan en 0
    C, B, total, nuevos = {}, [], None, []
    for r in tabla('Centros de acopio de cada provincia'):
        if str(r['Provincia']).startswith('Total'): total = r; continue
        n = buscar(r['Centro de acopio'], r['Provincia']); assert n not in C, r
        cols = list(r)[list(r).index('% del stock') + 1:]; nuevos = [k for k in cols if k not in TIPOS]
        C[n] = r; por = [(TIPOS.get(k, ('Otros', k)), ent(r[k])) for k in cols]
        assert sum(v for _, v in por) == ent(r['En stock']), r
        B += [{'n': n, 'tipo_bien': t, 'bien': b, 'stock_total': v} for (t, b), v in por if v]
    col = {'ingresos': 'Recibidos', 'egresos': 'Entregados', 'por_entregar': 'Por entregar al corte', 'en_camino': 'Enviados a otro centro', 'por_recibir': 'Por recibir de otro centro', 'stock_total': 'En stock'}
    S = []
    for n in sorted(centros):
        c = centros[n]; v = {k: ent(C.get(n, {}).get(x)) for k, x in col.items()}
        env = sum(t['bienes'] for t in T if t['n_origen'] == n); lle = sum(t['bienes'] - t['por_recibir'] for t in T if t['n_destino'] == n)
        assert v['en_camino'] == sum(t['por_recibir'] for t in T if t['n_origen'] == n) and v['por_recibir'] == sum(t['por_recibir'] for t in T if t['n_destino'] == n), (n, v)
        S.append({'fecha_corte': f'{a}-{m}-{d}', 'hora_corte': hora, 'n': n, 'codigo': f'PD26-{n:03d}', 'centro': NOM.get(n, c['ciudad']), **{k: c[k] for k in dpa}, **v, 'tras_recibidos': lle, 'tras_enviados': env})
        dif = v['ingresos'] + lle - v['egresos'] - env - v['stock_total']
        if dif: print(f'  aviso, centro {n} ({S[-1]["centro"]}): recibidos + llegados − entregados − enviados supera al stock en {dif}')
    for k, x in col.items(): assert sum(s[k] for s in S) == ent(total[x]), (k, total[x])
    for k in nuevos: print(f'  aviso, bien nuevo en el reporte: «{k}» ({ent(total[k])}). Va en «Otros»; para otro grupo, agréguelo a TIPOS.')
    B.sort(key=lambda b: (b['n'], ORDEN.index(b['tipo_bien']), b['bien']))
    for nombre, L in (('reporte_centros', S), ('reporte_bienes', B), ('reporte_traslados', T)):
        with open(raiz / f'data/{nombre}.csv', 'w', encoding='utf-8', newline='') as h:
            w = csv.DictWriter(h, L[0]); w.writeheader(); w.writerows(L)
    print('corte', S[0]['fecha_corte'], hora, {k: sum(s[k] for s in S) for k in col}, 'centros con stock', sum(s['stock_total'] > 0 for s in S), 'traslados', len(T))
    for t in T: print('  ', t['codigo'], t['n_origen'], t['origen'], '->', t['n_destino'], t['destino'], t['bienes'], t['por_recibir'], t['estado'])
    print('  asignación:', {f"{r['Provincia']} / {r['Centro de acopio']}": n for n, r in sorted(C.items())})

if __name__ == '__main__': main()