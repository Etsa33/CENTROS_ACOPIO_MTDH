"""Capas DPA limpias para el mapa (sin huecos, traslapes ni fragmentos entre vecinos).

Parte de la DPA oficial del MDG (Organización Territorial del Estado, 17/07/2026, parroquias a resolución completa):
1. ajusta vértices a una grilla de 1 m (UTM 17S);
2. simplifica TODAS las parroquias juntas como cobertura (shapely.coverage_simplify), así los bordes
   compartidos se simplifican una sola vez y siguen coincidiendo;
3. corrige lo que quede: traslapes (se quedan en una sola parroquia) y huecos internos (se asignan a la
   parroquia vecina con más borde común); quita restos < 100 m²;
4. arma cantones y provincias uniendo las parroquias (unión de cobertura, sin astillas).
Los códigos DPA no cambian; los nombres se toman de las capas actuales del mapa (tildes correctas).
Solo es para visualización: la DPA oficial sigue siendo la fuente.

Uso: python 11_dpa_topologia.py <carpeta CENTROS_ACOPIO> <shp parroquial MDG> [tolerancia_m=60] [carpeta_salida=data]
"""
import sys, json, time
import numpy as np, geopandas as gpd, shapely
from shapely import STRtree

raiz, shp = sys.argv[1], sys.argv[2]
TOL = float(sys.argv[3]) if len(sys.argv) > 3 else 60.0
SAL = sys.argv[4] if len(sys.argv) > 4 else raiz + r"\data"
t0 = time.time()
def log(*a): print(f"[{time.time()-t0:5.0f}s]", *a, flush=True)

g = gpd.read_file(shp, columns=["DPA_PARROQ", "DPA_CANTON", "DPA_PROVIN"])
if g.crs.to_epsg() != 32717: g = g.to_crs(32717)
log("parroquias", len(g), "vértices", int(shapely.get_num_coordinates(g.geometry.values).sum()))

geoms = shapely.make_valid(shapely.set_precision(g.geometry.values, 1.0))
geoms = np.array([shapely.union_all([p for p in shapely.get_parts(x) if p.geom_type == "Polygon"]) for x in geoms])
log("cobertura válida antes:", shapely.coverage_is_valid(geoms))

s = shapely.coverage_simplify(geoms, tolerance=TOL, simplify_boundary=True)
s = shapely.make_valid(s)
s = np.array([shapely.union_all([p for p in shapely.get_parts(x) if p.geom_type == "Polygon"]) for x in s])
log("simplificado, vértices", int(shapely.get_num_coordinates(s).sum()))

# --- traslapes: la intersección se queda en la parroquia de menor índice
arbol = STRtree(s)
pares = arbol.query(s, predicate="intersects")
n_tras = 0
for i, j in zip(*pares):
    if i >= j: continue
    inter = shapely.intersection(s[i], s[j])
    if inter.area > 0.01:
        s[j] = shapely.difference(s[j], s[i]); n_tras += 1
log("traslapes corregidos:", n_tras)

# --- huecos internos de la unión nacional: se asignan al vecino con más borde común
u = shapely.union_all(s)
huecos = [shapely.Polygon(h) for p in shapely.get_parts(u) for h in p.interiors]
grandes = [h.area for h in huecos if h.area > 1e6]
log("huecos:", len(huecos), "| > 1 km² (se dejan):", [round(a / 1e6, 1) for a in grandes])
arbol = STRtree(s)
for h in huecos:
    if h.area > 1e6: continue
    cand = arbol.query(h.buffer(0.5))
    if not len(cand): continue
    k = max(cand, key=lambda c: shapely.intersection(s[c].boundary, h.buffer(0.5)).length)
    s[k] = shapely.union_all([s[k], h])

# --- restos diminutos y huecos internos diminutos dentro de cada parroquia
def limpiar(x):
    partes = [p for p in shapely.get_parts(shapely.make_valid(x)) if p.geom_type == "Polygon"]
    grandes = [p for p in partes if p.area >= 100] or partes[:1]
    grandes = [shapely.Polygon(p.exterior, [r for r in p.interiors if shapely.Polygon(r).area >= 100]) for p in grandes]
    return shapely.union_all(grandes)
s = np.array([limpiar(x) for x in s])
log("cobertura válida después:", shapely.coverage_is_valid(s))

par = gpd.GeoDataFrame(g.drop(columns="geometry"), geometry=s, crs=32717)

def disolver(campo):
    out = par.groupby(campo).geometry.apply(lambda x: shapely.coverage_union_all(x.values))
    out = gpd.GeoDataFrame(geometry=out, crs=32717).reset_index()
    out["geometry"] = [limpiar(x) for x in out.geometry]
    return out
can, prov = disolver("DPA_CANTON"), disolver("DPA_PROVIN")

# nombres y campos de las capas actuales (mismos códigos)
def nombres(capa, campo):
    return gpd.read_file(f"{raiz}\\data\\{capa}.geojson").drop(columns="geometry")
cn = nombres("dpa_cantones", "DPA_CANTON"); pn = nombres("dpa_provincias", "DPA_PROVIN"); qn = nombres("dpa_parroquias_centros", "DPA_PARROQ")
prov = pn.merge(prov, on="DPA_PROVIN", how="left")
can = cn.merge(can, on="DPA_CANTON", how="left")
pc = qn.merge(par[["DPA_PARROQ", "geometry"]], on="DPA_PARROQ", how="left")
for nom, df in [("provincias", prov), ("cantones", can), ("parroquias_centros", pc)]:
    falt = df[df.geometry.isna()]
    if len(falt): log(f"ATENCIÓN {nom}: sin geometría en la DPA MDG ->", falt.iloc[:, 0].tolist())

def escribir(df, nombre):
    gdf = gpd.GeoDataFrame(df, geometry="geometry", crs=32717).to_crs(4326)
    gdf = gdf[gdf.geometry.notna()].copy()
    # redondeo a 5 decimales (~1 m) aquí, para que ninguna parte diminuta colapse en una línea al escribir;
    # solo polígonos, sin restos < ~100 m² ni huecos < ~1000 m²
    def pol(x):
        x = shapely.make_valid(shapely.set_precision(x, 1e-5))
        ps = [p for p in shapely.get_parts(x) if p.geom_type == "Polygon" and p.area > 1e-8]
        ps = [shapely.Polygon(p.exterior, [r for r in p.interiors if shapely.Polygon(r).area > 1e-7]) for p in ps]
        return shapely.union_all(ps)
    gdf["geometry"] = [pol(x) for x in gdf.geometry]
    hs = [(r.iloc[0], round(shapely.Polygon(h).area * 1e10)) for _, r in gdf.iterrows()
          for p in shapely.get_parts(r.geometry) for h in p.interiors]
    if hs: log(f"  {nombre}: huecos internos (código, ~m²):", hs[:10])
    f = f"{SAL}\\{nombre}.geojson"
    gdf.to_file(f, driver="GeoJSON", engine="pyogrio", layer_options={"COORDINATE_PRECISION": 5, "RFC7946": "YES"})
    log(nombre, len(gdf), "rasgos, vértices", int(shapely.get_num_coordinates(gdf.geometry.values).sum()))
escribir(prov, "dpa_provincias"); escribir(can, "dpa_cantones"); escribir(pc, "dpa_parroquias_centros")
log("listo ->", SAL)
