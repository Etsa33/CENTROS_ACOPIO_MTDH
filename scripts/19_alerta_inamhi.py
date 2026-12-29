# Advertencia meteorológica del INAMHI (meteo_warnings_no_XX.geojson) -> data/advertencia_inamhi.geojson
# Uso (entorno geo): python -I scripts/19_alerta_inamhi.py . <meteo_warnings_no_XX.geojson> [--sin-nivel Crítico|omitir] [--critico=lon,lat ...] [--hueco=lon,lat,Nivel ...] [--tipo="título del PDF"]
# OJO: la capa del INAMHI trae el nivel crítico (gris oscuro en el PDF) SIN nivel. Si hay zonas así, el script se detiene hasta que se
# compare con el PDF y se indique --sin-nivel. --critico sube a crítico el polígono que contiene ese punto, cuando el PDF lo pinta
# así y la capa no (n.º 95: isla Puná, --critico=-80.13,-2.85). --hueco llena con el nivel del PDF un cantón que falta en la capa
# (Sevilla Don Bosco, cantón nuevo: n.º 95, --hueco=-77.87,-2.49,Alto).
# En la fuente las zonas pueden venir una dentro de otra (Medio contiene a Alto y este a Muy Alto): aquí cada lugar queda
# con su nivel más alto. La crecida va aparte, encima. Los bordes se simplifican cerca de 50 m (la crecida, 10 m).
import json, pathlib, sys
import shapely
from shapely.geometry import mapping, shape

raiz, base = pathlib.Path(sys.argv[1]), sys.argv[2]
ops = sys.argv[3:]
SIN = ops[ops.index('--sin-nivel') + 1] if '--sin-nivel' in ops else None
PUNTOS = [shapely.Point(*map(float, o.split('=', 1)[1].split(','))) for o in ops if o.startswith('--critico=')]
F = json.load(open(base, encoding='utf-8-sig'))['features']
sin = [f for f in F if not f['properties'].get('level')]
if sin and SIN not in ('Crítico', 'omitir'): raise SystemExit(f'{len(sin)} zonas sin nivel: compare con el PDF de la advertencia e indique --sin-nivel Crítico o --sin-nivel omitir.')
if sin: print(len(sin), 'zonas sin nivel:', SIN)
for f in sin: f['properties']['level'] = SIN
F = [f for f in F if f['properties']['level'] != 'omitir']
for q in PUNTOS:  # cada polígono suelto (una isla) puede subir a crítico
    n = 0
    for f in [f for f in F if f['properties']['level'] not in ('Crítico', 'Crecida')]:
        for p in shapely.get_parts(shapely.make_valid(shape(f['geometry']))):
            if p.geom_type == 'Polygon' and p.contains(q): F.append({'properties': {**f['properties'], 'level': 'Crítico'}, 'geometry': mapping(p)}); n += 1
    if not n: raise SystemExit(f'No hay ninguna zona en {q}')
    print('sube a crítico', q, n)
for o in [o.split('=', 1)[1].split(',') for o in ops if o.startswith('--hueco=')]:
    q = shapely.Point(float(o[0]), float(o[1])); u = shapely.union_all([shapely.make_valid(shape(f['geometry'])) for f in F if f['properties']['level'] != 'Crecida']).buffer(1e-5)
    h = [shapely.Polygon(r).buffer(2e-5) for p in shapely.get_parts(u) for r in p.interiors if shapely.Polygon(r).contains(q)]
    if len(h) != 1: raise SystemExit(f'No hay un hueco cerrado en {q}')
    F.append({'properties': {**F[0]['properties'], 'level': o[2]}, 'geometry': mapping(h[0])}); print('hueco lleno', q, o[2], round(h[0].area, 4), 'grados²')
P = F[0]['properties']
assert len({(f['properties']['no'], f['properties']['start'], f['properties']['end']) for f in F}) == 1, 'hay más de una advertencia'
for o in ops:
    if o.startswith('--tipo='): P['type'] = o[7:]
NIV = ['Crítico', 'Muy Alto', 'Alto', 'Medio']
assert {f['properties']['level'] for f in F} <= {*NIV, 'Crecida'}, 'nivel desconocido'
pol = lambda g: shapely.multipolygons([p for p in shapely.get_parts(shapely.make_valid(g)) if p.geom_type == 'Polygon' and p.area > 1e-8])
une = lambda k: shapely.union_all([shapely.make_valid(shape(f['geometry'])) for f in F if f['properties']['level'] == k])
zonas, arriba = {}, shapely.Polygon()
for k in NIV:
    z = une(k)
    if not z.is_empty: zonas[k] = pol(shapely.set_precision(z.difference(arriba), 1e-6)); arriba = arriba.union(z)
zonas = dict(zip(zonas, shapely.coverage_simplify(list(zonas.values()), 0.0005)))
cre = une('Crecida')
if not cre.is_empty: zonas['Crecida'] = shapely.simplify(cre, 0.0001)
def red(x): return [red(y) for y in x] if isinstance(x[0], (list, tuple)) else [round(v, 5) for v in x[:2]]
out = []
for k, g in zonas.items():
    g = pol(g); out.append({'type': 'Feature', 'properties': {**{q: P[q] for q in ('no', 'year', 'type', 'start', 'end')}, 'level': k}, 'geometry': {'type': 'MultiPolygon', 'coordinates': red(mapping(g)['coordinates'])}})
    print(k, round(g.area, 4), 'grados²')
(raiz / 'data/advertencia_inamhi.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': out}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='\n')
print('Advertencia', P['no'], P['start'], P['end'])