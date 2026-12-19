# Bienes y traslados de los centros de acopio (base «Base_geografica_centros_acopio_DD-MM-AAAA.xlsx», hojas Centros_mapa y Traslados_mapa)
# -> data/stock_centros.csv y data/traslados_centros.csv
# Uso: python -I scripts/18_stock_centros.py . <Base_geografica_centros_acopio.xlsx>
# id_centro es el n.º del listado oficial (1 a 53). Un traslado aparece como salida en el origen y entrada en el destino: son los mismos bienes.
import csv, json, pathlib, sys, unicodedata
from datetime import datetime
import openpyxl

raiz, base = pathlib.Path(sys.argv[1]), sys.argv[2]
NOM = {7: 'Riobamba (Dirección Provincial)', 9: 'Ambato (Mariano Castillo)', 10: 'Ambato (Pareja Diezcanseco)', 36: 'Quito Sur', 37: 'Quito Norte'}
sin = lambda s: unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().upper()
wb = openpyxl.load_workbook(base, data_only=True)
def hoja(h):
    f = list(wb[h].iter_rows(values_only=True))
    return [dict(zip(f[0], r)) for r in f[1:] if r[0]]
def guardar(nombre, filas):
    with open(raiz / 'data' / nombre, 'w', encoding='utf-8', newline='') as h:
        w = csv.DictWriter(h, filas[0]); w.writeheader(); w.writerows(filas)

centros = {f['properties']['n']: f['properties'] for f in json.loads((raiz / 'data/centros_acopio.geojson').read_text(encoding='utf-8-sig'))['features']}
out = []
for f in hoja('Centros_mapa'):
    n = int(f['id_centro']); c = centros[n]; v = {}
    assert f['codigo_centro'] == f'PD26-{n:03d}', f
    assert sin(c['provincia_dpa']).startswith(sin(f['provincia'])) and sin(c['ciudad']) in sin(f['centro']), (f['centro'], c['ciudad'])
    for o, d in (('stock', 'stock'), ('entrada', 'en_traslado'), ('salida', 'salida')):
        p = [int(f[f'{o}_{q}'] or 0) for q in ('agua', 'kits', 'toldos', 'total')]
        assert sum(p[:3]) == p[3], (n, o)
        v |= dict(zip(('agua_envases', 'kits_alimentos', 'toldos', 'stock_total') if o == 'stock' else (f'agua_{d}', f'kits_{d}', f'toldos_{d}', f'total_{d}'), p))
    k = f['corte'] if isinstance(f['corte'], datetime) else datetime.strptime(str(f['corte'])[:16], '%d/%m/%Y %H:%M')
    out.append({'fecha_corte': k.strftime('%Y-%m-%d'), 'hora_corte': k.strftime('%H:%M'), 'n': n, 'cod_prov': c['cod_prov'], 'provincia_dpa': c['provincia_dpa'], 'centro': NOM.get(n, c['ciudad']), **v})
assert len({o['n'] for o in out}) == len(out)
tras = []
for f in hoja('Traslados_mapa'):
    if f['estado'] != 'ABIERTO': continue
    a, b = (int(f[k][-3:]) for k in ('codigo_origen', 'codigo_destino')); q = [int(f[k] or 0) for k in ('agua', 'kits', 'toldos', 'total_pendiente')]
    assert sum(q[:3]) == q[3] and a in centros and b in centros, f
    tras.append({'origen': a, 'destino': b, 'fecha_despacho': f['fecha_despacho'].strftime('%Y-%m-%d'), 'agua': q[0], 'kits': q[1], 'toldos': q[2], 'total': q[3]})
# el detalle de traslados debe cuadrar con las entradas y salidas de cada centro
for o in out:
    assert sum(t['total'] for t in tras if t['destino'] == o['n']) == o['total_en_traslado'], o
    assert sum(t['total'] for t in tras if t['origen'] == o['n']) == o['total_salida'], o
guardar('stock_centros.csv', out); guardar('traslados_centros.csv', tras)
print(len(out), 'centros; stock', sum(o['stock_total'] for o in out), 'en', sum(o['stock_total'] > 0 for o in out), 'centros y', len({o['cod_prov'] for o in out if o['stock_total']}), 'provincias; traslado', sum(t['total'] for t in tras), out[0]['fecha_corte'], out[0]['hora_corte'])