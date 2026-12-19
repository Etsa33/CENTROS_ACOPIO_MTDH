# Bienes de los centros de acopio (base «Base_centros_acopio_DD-MM-AAAA.xlsx», hoja Centros_acopio) -> data/stock_centros.csv
# Uso: python -I scripts/18_stock_centros.py . <Base_centros_acopio.xlsx>
# La base tiene su propia numeración: aquí se relaciona cada fila con el n.º del listado oficial (1 a 53).
import csv, json, pathlib, sys, unicodedata
import openpyxl

raiz, base = pathlib.Path(sys.argv[1]), sys.argv[2]
# (provincia, nombre en la base) -> n.º del listado. Riobamba: la base no indica cuál de los tres centros es.
REL = {('MANABI', 'Portoviejo'): '50', ('MANABI', 'Distrito Tipo A Manta'): '53', ('MANABI', 'Distrito Tipo A Chone'): '52',
       ('MANABI', 'Distrito Tipo A Jama (Bahía de Caráquez)'): '51', ('LOS RIOS', 'Distrito Tipo A Quevedo'): '29',
       ('LOJA', 'Dirección Provincial de Loja'): '26', ('SANTO DOMINGO DE LOS TSACHILAS', 'Santo Domingo'): '19',
       ('ZAMORA CHINCHIPE', 'Yantzaza'): '31', ('CHIMBORAZO', 'Riobamba'): '5-7', ('PICHINCHA', 'Distrito Tipo B Quito Sur'): '36',
       ('PICHINCHA', 'Distrito Tipo B Quito Norte'): '37', ('PICHINCHA', 'Quito'): '35', ('AZUAY', 'Cuenca'): '1',
       ('GUAYAS', 'Distrito Tipo A El Empalme'): '18', ('PASTAZA', 'Puyo'): '34', ('EL ORO', 'Pasaje'): '22',
       ('TUNGURAHUA', 'Ambato (Calle Mariano Castillo)'): '9', ('TUNGURAHUA', 'Ambato (Pareja Diezcanseco)'): '10', ('NAPO', 'Tena'): '32'}
NOM = {'36': 'Quito Sur', '37': 'Quito Norte', '9': 'Ambato (Mariano Castillo)', '10': 'Ambato (Pareja Diezcanseco)', '5-7': 'Riobamba*'}
sin = lambda s: unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().upper()

ws = openpyxl.load_workbook(base, data_only=True)['Centros_acopio']
cab = [c.value for c in ws[1]]
filas = [dict(zip(cab, f)) for f in ws.iter_rows(min_row=2, values_only=True) if f[0]]
centros = {str(f['properties']['n']): f['properties'] for f in json.loads((raiz / 'data/centros_acopio.geojson').read_text(encoding='utf-8-sig'))['features']}
out = []
for f in filas:
    k = (sin(f['provincia']), f['centro_acopio'].strip())
    if k not in REL: sys.exit(f'Centro sin relacionar con el listado: {k}. Agréguelo en REL.')
    n = REL[k]; c = centros[n.split('-')[0]]
    assert sin(c['provincia_dpa']) == k[0], (k, n)
    v = {q: int(f[q] or 0) for q in ('agua_envases', 'kits_alimentos', 'toldos', 'stock_total', 'agua_en_traslado', 'kits_en_traslado', 'total_en_traslado')}
    assert v['agua_envases'] + v['kits_alimentos'] + v['toldos'] == v['stock_total'], k
    assert v['agua_en_traslado'] + v['kits_en_traslado'] == v['total_en_traslado'], k
    fc = f['fecha_corte']; fc = fc.strftime('%Y-%m-%d') if hasattr(fc, 'strftime') else str(fc)
    if '/' in fc: fc = '-'.join(reversed(fc.split('/')))
    hc = f['hora_corte']; hc = hc.strftime('%H:%M') if hasattr(hc, 'strftime') else str(hc)[:5]
    out.append({'fecha_corte': fc[:10], 'hora_corte': hc, 'n': n, 'cod_prov': c['cod_prov'], 'provincia_dpa': c['provincia_dpa'], 'centro': NOM.get(n, c['ciudad']), **v})
assert len({o['n'] for o in out}) == len(out)
with open(raiz / 'data/stock_centros.csv', 'w', encoding='utf-8', newline='') as h:
    w = csv.DictWriter(h, out[0]); w.writeheader(); w.writerows(out)
print(len(out), 'filas', 'stock', sum(o['stock_total'] for o in out), 'traslado', sum(o['total_en_traslado'] for o in out), out[0]['fecha_corte'], out[0]['hora_corte'])
