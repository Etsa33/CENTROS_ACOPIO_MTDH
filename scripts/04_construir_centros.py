"""Construye la capa de centros de acopio a partir de la MATRIZ consolidada del MTDH.

Matriz base: 00_fuentes/05_mtdh/excel/Centros_acopio/Puntos_de_Donacion_2026_DPA_coordenadas.xlsx
(hoja PUNTOS_DONACION: datos del PDF, códigos DPA 2026 por parroquia, coordenadas y validación).
Se respetan sus 26 columnas y su orden; solo se completan o corrigen las coordenadas de los puntos
sin coordenada o que caen en otro cantón (diccionario CORR), con el cruce de calles de la dirección
en OpenStreetMap (script 03). Luego se recalcula el cruce espacial con la DPA (MDG, 1.051 polígonos).

Salidas (internas, fuera del repositorio): ../01_auxiliares/centros_acopio_interno.geojson y .csv.
La capa pública data/centros_acopio.geojson la arma el script 12 (sin campos de validación).
Uso (entorno conda geo):
  python -I 04_construir_centros.py <carpeta CENTROS_ACOPIO> <matriz.xlsx> <dpa_parroquias.geojson> [<complemento DPA.xlsx>]
El 4.º argumento (opcional) es un Excel complementado por la DGID del que se toman los campos DPA
(p. ej. 00_fuentes/05_mtdh/excel/centros_acopio_nivel_nacional_101226_6_18.xlsx).
"""
import json
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd
from openpyxl import load_workbook
from shapely.geometry import Point

# Columnas de la matriz (fila 5) -> clave en el GeoJSON. El orden es el de la matriz.
COLS = [
    ("N.º", "n"), ("Provincia", "provincia"), ("Provincia / Distrito", "prov_distrito"), ("Ciudad", "ciudad"),
    ("Parroquia", "parroquia_pdf"), ("Cód. provincia", "cod_prov"), ("Provincia (DPA)", "provincia_dpa"),
    ("Cód. cantón", "cod_canton"), ("Cantón (DPA)", "canton_dpa"), ("Cód. parroquia", "cod_parroquia"),
    ("Parroquia (DPA)", "parroquia_dpa"), ("Tipo de parroquia", "tipo_parroquia"),
    ("Cód. cabecera / parroquia rural", "cod_poligono"), ("Observación DPA", "obs_dpa"), ("Dirección", "direccion"),
    ("Ubicación (enlace)", "enlace_maps"), ("Latitud", "lat"), ("Longitud", "lon"),
    ("Fuente de la coordenada", "fuente_coord"), ("Lugar que muestra Google Maps", "lugar_gmaps"),
    ("Precisión", "precision"), ("Cód. DPA donde cae el punto", "cod_dpa_punto"),
    ("¿Coincide con la DPA asignada?", "coincide_dpa"), ("Días de atención", "dias_atencion"),
    ("Horario", "horario"), ("Pág. PDF", "pag_pdf"),
]

OSM = "Cruce de calles de la dirección (OpenStreetMap)"
# N.º -> (lat, lon, fuente, lugar, precisión)
CORR = {
    7: (-1.6588218, -78.660276, OSM, "Cruce Las Palmeras y Junín, Riobamba", "Cruce de calles"),
    33: (-0.4675821, -76.9872927, OSM, "Cruce Enrique Castillo y Quito, El Coca (el enlace solo era una búsqueda)", "Cruce de calles"),
    38: (-2.7385889, -78.848595, OSM, "Luis Cordero entre Solano y Serrano, Azogues (punto medio de la cuadra)", "Cruce de calles"),
    39: (-2.4254893, -79.3373583, OSM, "Calle del Zafrero entre Manuel J. Calle y Ángel María Iglesias, La Troncal (punto medio)", "Cruce de calles"),
    47: (0.3029303, -78.2640124, OSM, "Cruce 24 de Mayo y Salinas, Cotacachi (el enlace abría un CDI de Otavalo)", "Cruce de calles"),
    48: (0.3361866, -78.2162663, OSM, "Cruce Arturo Pérez y Av. Julio Miguel Aguinaga, Atuntaqui (el enlace abría un CDI de Quito)", "Cruce de calles"),
    # verificadas en territorio por la DGID (11/12/2026)
    2: (-2.897075, -78.781845, "Verificada en territorio (DGID, 11/12/2026)", "Av. Loja y Av. Sucre, Gualaceo", "Punto verificado"),
    19: (-0.2571033, -79.180046, "Verificada en territorio (DGID, 11/12/2026)", "MIES instalaciones, Santo Domingo", "Punto verificado"),
}


def leer_matriz(xlsx):
    df = pd.read_excel(xlsx, sheet_name="PUNTOS_DONACION", header=4, dtype=str)
    df = df[df["N.º"].notna() & df["N.º"].str.fullmatch(r"\d+")]
    # los enlaces están como hipervínculo («Ver en mapa»): leer la URL real
    ws = load_workbook(xlsx)["PUNTOS_DONACION"]
    cab = [c.value for c in ws[5]]
    ip = cab.index("Ubicación (enlace)")
    url = {}
    for row in ws.iter_rows(min_row=6):
        if row[0].value is None:
            continue
        c = row[ip]
        url[str(row[0].value)] = c.hyperlink.target if c.hyperlink else (c.value or "")
    filas = []
    for _, r in df.iterrows():
        f = {k: ("" if pd.isna(r[c]) else str(r[c]).strip()) for c, k in COLS}
        f["enlace_texto"] = f["enlace_maps"]
        f["enlace_maps"] = url.get(f["n"], "")
        filas.append(f)
    return filas


# Listado oficial vigente (prioritario): «Copia de Punto Donaciones 2026-1.xlsx» (53 centros, actualizado el 11/12/2026).
# Respecto de la matriz (52): en Ambato el Centro Comercial Caracol (N.º 10) se reemplaza por Pareja Diezcanseco;
# cambian días de Paute y horario de Calvas; en Ibarra se mantiene Quito y 13 de Abril (N.º 45) y se agrega el
# CDI Jaramillo Pérez (ALTAS). Las claves son el N.º de la matriz.
BAJAS = set()
CAMBIOS = {
    3: {"dias_atencion": "Del lunes 23 de noviembre al lunes 23 de diciembre"},
    27: {"horario": "8h00 a 16h30"},
    45: {"parroquia_pdf": "El Sagrario", "direccion": "Calles Quito y 13 de Abril, diagonal a la Policía Judicial"},
}
# centros nuevos: se insertan después del N.º de la matriz indicado (orden del listado oficial)
ALTAS = {
    45: [{"n_matriz": 54, "provincia": "IMBABURA", "prov_distrito": "Imbabura", "ciudad": "Ibarra", "parroquia_pdf": "El Sagrario",
          "cod_prov": "10", "provincia_dpa": "IMBABURA", "cod_canton": "1001", "canton_dpa": "IBARRA", "cod_parroquia": "100150",
          "parroquia_dpa": "SAN MIGUEL DE IBARRA", "tipo_parroquia": "CABECERA CANTONAL", "cod_poligono": "100150",
          "obs_dpa": "El listado indica parroquia El Sagrario (urbana), dentro de la cabecera cantonal San Miguel de Ibarra.",
          "direccion": "CDI Dr. Luis Jaramillo Pérez, calle Borrero y Rocafuerte (esquina)",
          "enlace_maps": "https://maps.app.goo.gl/MBbrH6vEcPa1NMqe7", "enlace_texto": "Ver en mapa", "lat": 0.3534246, "lon": -78.1158599,
          "fuente_coord": "Enlace corto de Google Maps resuelto (listado oficial)",
          "lugar_gmaps": "Centro de Desarrollo Infantil CDI Dr. Luis Jaramillo Perez", "precision": "Lugar de Google Maps",
          "dias_atencion": "Lunes a viernes", "horario": "8h00 a 17h00", "pag_pdf": "", "coord_corregida": "No"}],
}
REEMPLAZOS = {
    10: {"n_matriz": 53, "ciudad": "Ambato", "parroquia_pdf": "Huachi Chico", "direccion": "Pareja Diezcanseco entre Noboa y Caamaño",
         "enlace_maps": "https://maps.app.goo.gl/1hK2cZS4kc2NDCnN6", "enlace_texto": "Ver en mapa", "lat": -1.275937, "lon": -78.632431,
         "fuente_coord": "Enlace corto de Google Maps resuelto (listado oficial)", "lugar_gmaps": "Coordenada -1.275937, -78.632431",
         "precision": "Punto del enlace", "cod_parroquia": "180103", "parroquia_dpa": "HUACHI CHICO", "tipo_parroquia": "PARROQUIA URBANA",
         "cod_poligono": "180150", "obs_dpa": "", "dias_atencion": "Lunes a viernes", "horario": "8h00 a 16h30", "pag_pdf": ""},
}

DPA_CAMPOS = ["Cód. cantón", "Cantón (DPA)", "Cód. parroquia", "Parroquia (DPA)", "Tipo de parroquia",
              "Cód. cabecera / parroquia rural", "Observación DPA"]


def complementar_dpa(filas, xlsx):
    """Toma los campos DPA de un Excel complementado por la DGID (misma hoja PUNTOS_DONACION, encabezados en la fila 5)."""
    df = pd.read_excel(xlsx, sheet_name="PUNTOS_DONACION", header=4, dtype=str)
    df = df[df["N.º"].notna() & df["N.º"].str.fullmatch(r"\d+")].set_index("N.º")
    k = dict(COLS)
    for f in filas:
        if f["n"] not in df.index:
            continue
        for c in DPA_CAMPOS:
            v = df.at[f["n"], c]
            v = "" if pd.isna(v) else str(v).strip()
            if v != f[k[c]]:
                print(f"  N.º {f['n']}: {c} {f[k[c]]!r} -> {v!r}")
                f[k[c]] = v


def main(base, xlsx, dpa_path, complemento=None):
    base = Path(base).resolve()
    filas = leer_matriz(xlsx)
    if complemento:
        complementar_dpa(filas, complemento)
    for f in filas:
        n = int(f["n"])
        f["n"] = n
        f["pag_pdf"] = int(float(f["pag_pdf"])) if f["pag_pdf"] else ""
        f["coord_corregida"] = "No"
        f["n_matriz"] = n
        if n in CORR:
            lat, lon, fte, lugar, prec = CORR[n]
            f.update(lat=lat, lon=lon, fuente_coord=fte, lugar_gmaps=lugar, precision=prec, coord_corregida="Sí")
        else:
            f["lat"], f["lon"] = float(f["lat"]), float(f["lon"])
        f.update(CAMBIOS.get(n, {}))
        if n in REEMPLAZOS:
            f.update(REEMPLAZOS[n])
    # listado oficial: quitar bajas, insertar altas y renumerar 1…N en el orden del listado
    filas = [f for f in filas if f["n_matriz"] not in BAJAS]
    for tras, nuevas in ALTAS.items():
        i = next(k for k, f in enumerate(filas) if f["n_matriz"] == tras)
        filas[i + 1:i + 1] = [dict(a) for a in nuevas]
    for i, f in enumerate(filas, 1):
        f["n"] = i
        f["id"] = f"CA-{i:02d}"

    # cruce espacial con la DPA 2026 (MDG): polígonos de cabecera cantonal y parroquias rurales
    dpa = gpd.read_file(dpa_path)[["DPA_PARROQ", "DPA_DESPAR", "DPA_DESCAN", "geometry"]]
    pts = gpd.GeoDataFrame(filas, geometry=[Point(f["lon"], f["lat"]) for f in filas], crs=4326)
    j = gpd.sjoin(pts, dpa, how="left", predicate="within")
    j = j[~j.index.duplicated()]
    for k, f in enumerate(filas):
        cod = j.iloc[k]["DPA_PARROQ"]
        f["cod_dpa_punto"] = cod if isinstance(cod, str) else ""
        f["coincide_dpa"] = "Sí" if f["cod_dpa_punto"] == f["cod_poligono"] else "No"

    campos = [k for _, k in COLS] + ["coord_corregida", "id", "n_matriz"]
    # salida INTERNA completa (con fuente y validación de la coordenada), fuera del repositorio;
    # la versión pública de data/ la arma el script 12
    interno = base.parent / "01_auxiliares"
    interno.mkdir(exist_ok=True)
    pd.DataFrame(filas)[campos].to_csv(interno / "centros_acopio_interno.csv", index=False, encoding="utf-8-sig")
    gj = {"type": "FeatureCollection", "name": "centros_acopio",
          "metadata": {"fuente": "MTDH – Puntos de Donación 2026 (PDF) y matriz Puntos_de_Donacion_2026_DPA_coordenadas.xlsx",
                       "dpa": "DPA 2026 – Ministerio de Gobierno (MDG)", "corte": "2026-12-10"},
          "features": [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [f["lon"], f["lat"]]},
                        "properties": {k: v for k, v in f.items() if k not in ("lat", "lon")} | {"lat": f["lat"], "lon": f["lon"]}}
                       for f in filas]}
    (interno / "centros_acopio_interno.geojson").write_text(json.dumps(gj, ensure_ascii=False, indent=1), encoding="utf-8")
    no = [f for f in filas if f["coincide_dpa"] != "Sí"]
    print(len(filas), "centros;", len(filas) - len(no), "coinciden con la DPA;", "no:", [(f["n"], f["ciudad"], f["cod_dpa_punto"]) for f in no])


if __name__ == "__main__":
    main(*sys.argv[1:5])
