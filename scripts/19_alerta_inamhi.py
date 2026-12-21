# Advertencia meteorológica del INAMHI (meteo_warnings_no_XX.geojson) -> data/advertencia_inamhi.geojson
# Uso (entorno geo): python -I scripts/19_alerta_inamhi.py . <meteo_warnings_no_XX.geojson>
# En la fuente las zonas pueden venir una dentro de otra (Medio contiene a Alto y este a Muy Alto): aquí cada lugar queda
# con su nivel más alto. La crecida va aparte, encima. Los bordes se simplifican cerca de 50 m (la crecida, 10 m).
import json, pathlib, sys
import shapely
from shapely.geometry import mapping, shape

raiz, base = pathlib.Path(sys.argv[1]), sys.argv[2]
F = json.load(open(base, encoding='utf-8-sig'))['features']
sin = [f for f in F if not f['properties'].get('level')]  # zonas sin nivel (en el mapa del INAMHI van en blanco): no tienen advertencia
if sin: print(len(sin), 'zonas sin nivel, se omiten')
F = [f for f in F if f['properties'].get('level')]
P = F[0]['properties']
assert len({(f['properties']['no'], f['properties']['start'], f['properties']['end']) for f in F}) == 1, 'hay más de una advertencia'
NIV = ['Muy Alto', 'Alto', 'Medio']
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