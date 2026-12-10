"""Construye la capa de centros de acopio (puntos de donación) a partir del PDF oficial.

Entrada : data/intermedios/enlaces_resueltos.csv (script 02) y las coordenadas corregidas abajo
          (cruces de calles en OpenStreetMap, script 03; códigos Plus).
Salida  : data/centros_acopio.geojson  (la que usa el mapa)
          data/centros_acopio.csv      (para revisar/editar en Excel)
          docs/revision_coordenadas.csv (solo los puntos que hay que verificar)
Validación: cada punto se cruza con los cantones DPA (MDG) del GEOPORTAL_MTDH; si el cantón no
coincide con la ciudad del PDF se marca para revisión.

Uso (entorno conda geo): python -I 04_construir_centros.py <carpeta CENTROS_ACOPIO> <dpa_parroquias.geojson>
"""
import csv
import json
import sys
import unicodedata
from pathlib import Path

import geopandas as gpd
from shapely.geometry import Point

# ---------------- Códigos Plus (Open Location Code) ----------------
ALF = "23456789CFGHJMPQRVWX"


RES = [20.0, 1.0, 0.05, 0.0025, 0.000125]


def _codificar(lat, lon):
    la, lo, c = lat + 90, lon + 180, ""
    for r in RES:
        a, b = int(la // r), int(lo // r)
        c += ALF[a] + ALF[b]
        la -= a * r
        lo -= b * r
    return c  # 10 caracteres, sin '+'


def _decodificar(c):
    """Centro de un código completo (10 u 11 caracteres, sin '+')."""
    lat, lon = -90.0, -180.0
    for i, r in enumerate(RES):
        lat += ALF.index(c[2 * i]) * r
        lon += ALF.index(c[2 * i + 1]) * r
    if len(c) > 10:  # 11.º carácter: rejilla de 5 filas x 4 columnas
        k = ALF.index(c[10])
        h, w = RES[-1] / 5, RES[-1] / 4
        return lat + (k // 4) * h + h / 2, lon + (k % 4) * w + w / 2
    return lat + RES[-1] / 2, lon + RES[-1] / 2


def decodificar_plus(codigo, ref_lat, ref_lon):
    """Recupera un código Plus corto (p. ej. 'XG6G+4QG') con una referencia cercana; devuelve el centro."""
    corto = codigo.upper().replace("+", "")
    faltan = 8 - codigo.index("+")
    c = _codificar(ref_lat, ref_lon)[:faltan] + corto
    lat, lon = _decodificar(c)
    celda = RES[faltan // 2 - 1] if faltan else 0  # tamaño del área cubierta por el prefijo
    if celda:  # elegir la celda vecina más cercana a la referencia
        if lat - ref_lat > celda / 2: lat -= celda
        elif ref_lat - lat > celda / 2: lat += celda
        if lon - ref_lon > celda / 2: lon -= celda
        elif ref_lon - lon > celda / 2: lon += celda
    return round(lat, 6), round(lon, 6)


# ---------------- Tabla del PDF (Puntos_de_Donacion_2026_VF.pdf) ----------------
LV = "Lunes a viernes"
# (provincia, provincia/distrito, ciudad, parroquia, dirección, días, horario, n.º de enlace del PDF o None)
PDF = [
    ("AZUAY", "Azuay", "Cuenca", "Sucre", "Remigio Crespo y Los Ríos", "Lunes a viernes, del 7 al 22 de diciembre", "8h00 a 17h00", 1),
    ("AZUAY", "Distrito Tipo A Gualaceo", "Gualaceo", "Gualaceo", "Av. Loja y Av. Sucre", "Lunes a viernes", "8h00 a 17h00", 2),
    ("AZUAY", "Distrito Tipo A Gualaceo", "Paute", "Paute", "Unidad de Desarrollo Social del GAD Municipal de Paute, calle Luntur y Av. Interoceánica", "Del lunes 23 de noviembre al miércoles 23 de diciembre", "8h00 a 17h00", 3),
    ("BOLÍVAR", "Bolívar", "Guaranda", "Veintimilla", "Eloy Alfaro y Azuay", LV, "8h00 a 16h30", 4),
    ("CHIMBORAZO", "Chimborazo", "Riobamba", "Maldonado, Lizarzaburu", "Gobernación de Chimborazo, calle Primera Constituyente y 5 de Junio", LV, "8h00 a 16h45", 5),
    ("CHIMBORAZO", "Chimborazo", "Riobamba", "Maldonado, Lizarzaburu", "Plaza Alfaro, Av. Daniel León Borja y Pasaje Espectador", LV, "8h00 a 16h45", 6),
    ("CHIMBORAZO", "Chimborazo", "Riobamba", "Maldonado, Lizarzaburu", "Dirección Provincial del MTDH, calle Palmeras y Junín", LV, "8h00 a 16h45", None),
    ("COTOPAXI", "Cotopaxi", "Latacunga", "Ignacio Flores", "Sánchez de Orellana 5751 y Luis Fernando Ruiz", LV, "8h00 a 16h30", 7),
    ("TUNGURAHUA", "Tungurahua", "Ambato", "La Matriz", "Calle Mariano Castillo y Antonio José de Sucre (Gobernación de Tungurahua)", LV, "8h00 a 16h30", 8),
    ("TUNGURAHUA", "Tungurahua", "Ambato", "Atocha-Ficoa", "(Centro Comercial Caracol) Av. Los Guaytambos y calle Montalvo", LV, "8h00 a 16h45", 9),
    ("ESMERALDAS", "Esmeraldas", "Esmeraldas", "Esmeraldas", "Bolívar entre Juan Montalvo y Rocafuerte", LV, "8h00 a 16h45", 10),
    ("ESMERALDAS", "Distrito Tipo B San Lorenzo", "San Lorenzo", "San Lorenzo", "Barrio Nuevo Horizontes, Av. Armada Nacional y Tácito Ortiz", LV, "8h00 a 16h45", 11),
    ("GUAYAS", "Guayas", "Guayaquil", "Tarqui", "Edificio Gobierno Zonal, Av. Francisco de Orellana y Justino Cornejo", LV, "8h00 a 16h45", 12),
    ("GUAYAS", "Distrito Tipo A Guayaquil Centro-Sur", "Guayaquil", "Ximena", "Illingworth 112 entre Pichincha y Malecón", LV, "8h00 a 16h45", 13),
    ("GUAYAS", "Distrito Tipo B Durán", "Durán", "Eloy Alfaro", "Av. Amazonas y calle Chone", LV, "8h00 a 16h45", 14),
    ("GUAYAS", "Distrito Tipo A Salitre", "Nobol", "Narcisa de Jesús", "Fundación Amazonas del Ecuador, Av. Río Amazonas y Roberto Núñez", LV, "8h00 a 17h00", 15),
    ("GUAYAS", "Distrito Tipo A Milagro", "Milagro", "Milagro", "Av. 17 de Septiembre y Av. Cristóbal Colón", LV, "8h00 a 16h45", 16),
    ("GUAYAS", "Distrito Tipo A El Empalme", "El Empalme", "Velasco Ibarra", "Vía Manabí, ciudadela San Miguel, frente a Mi Comisariato", LV, "8h00 a 16h45", 17),
    ("SANTO DOMINGO DE LOS TSÁCHILAS", "Santo Domingo de los Tsáchilas", "Santo Domingo", "Abraham Calazacón", "Vía a Quevedo km 1, sector Parque de la Madre", LV, "8h00 a 16h45", 18),
    ("EL ORO", "El Oro", "Machala", "Machala", "Boyacá y Palmeras", "Lunes y viernes", "14h00 a 16h00", 19),
    ("EL ORO", "El Oro", "El Guabo", "El Guabo", "Av. El Ejército entre Carchi y Sucre", "Viernes", "14h00 a 16h00", 20),
    ("EL ORO", "El Oro", "Pasaje", "Pasaje", "Plaza San Antonio", "Jueves", "14h00 a 16h00", 21),
    ("EL ORO", "El Oro", "Huaquillas", "Milton Reyes", "Cdla. Primero de Mayo, calle 10 de Agosto entre Carchi e Imbabura", "Miércoles y viernes", "14h00 a 16h45", 22),
    ("EL ORO", "Distrito Tipo A Piñas", "Santa Rosa", "Santa Rosa", "Calle Franco Romero Loayza", "Martes y jueves", "14h00 a 16h45", 23),
    ("EL ORO", "Distrito Tipo A Piñas", "Piñas", "Piñas", "Av. Kennedy, intersección García Moreno y Av. Ocho de Noviembre", "Lunes y viernes", "14h00 a 16h45", 24),
    ("LOJA", "Dirección Provincial de Loja", "Loja", "San Sebastián", "Lauro Guerrero y Venezuela", "Del 27 de noviembre al 23 de diciembre", "8h00 a 16h30", 25),
    ("LOJA", "Distrito Tipo A Calvas", "Calvas", "Chile", "Centenario y Carrera Chile", "Del 27 de noviembre al 23 de diciembre", "8h00 a 16h00", 26),
    ("LOS RÍOS", "Dirección Provincial", "Babahoyo", "Clemente Baquerizo", "General Barona entre Olmedo y Mejía", LV, "8h00 a 16h45", 27),
    ("LOS RÍOS", "Distrito Tipo A Quevedo", "Quevedo", "Quevedo", "Calle 2da. y La \"C\"", "Del 10 al 18 de diciembre de 2026", "8h00 a 16h45", 28),
    ("MORONA SANTIAGO", "Morona Santiago", "Huamboya", "Huamboya", "16 de Octubre y Tres Fundadores", "Del 1 al 7 de diciembre", "8h00 a 17h00", 29),
    ("ZAMORA CHINCHIPE", "Zamora Chinchipe", "Yantzaza", "Yantzaza", "Armando Arias y Av. Iván Riofrío", "Del 1 al 4 de diciembre", "13h00 a 15h00", 30),
    ("NAPO", "Napo", "Tena", "Tena", "Av. Pano y Víctor Hugo San Miguel, diagonal a Servientrega", LV, "8h00 a 14h45", 31),
    ("ORELLANA", "Orellana", "Francisco de Orellana", "El Coca", "Enrique Castillo y Quito", LV, "8h00 a 16h45", 32),
    ("PASTAZA", "Pastaza", "Puyo", "Puyo", "Av. Ceslao Marín y Vicente Rocafuerte", LV, "8h00 a 16h45", 33),
    ("PICHINCHA", "Pichincha", "Quito", "Mariscal", "Av. 6 de Diciembre y Wilson", LV, "8h00 a 16h45", 34),
    ("PICHINCHA", "Distrito Tipo B Quito Sur", "Quito", "Eloy Alfaro", "Av. Teniente Hugo Ortiz y Quevedo", LV, "8h00 a 16h45", 35),
    ("PICHINCHA", "Distrito Tipo B Quito Norte", "Quito", "Iñaquito", "Veracruz y Pedro Bedón", LV, "8h00 a 16h45", 36),
    ("CAÑAR", "Cañar", "Azogues", "Azogues", "Luis Cordero Z 7-211 entre Solano y Serrano", LV, "8h00 a 16h45", 37),
    ("CAÑAR", "Cañar", "La Troncal", "La Troncal", "El Zafrero entre Manuel de J. Calle y Ángel María Iglesias", LV, "8h00 a 16h45", 38),
    ("CARCHI", "Carchi", "Tulcán", "González Suárez", "Barrio El Bosque, Av. Los Álamos y Los Olivos", "Del 1 al 20 de diciembre de 2026", "10h00 a 16h00", 39),
    ("CARCHI", "Carchi", "Tulcán", "González Suárez", "Fuera de la CACET, calles Bolívar y Atahualpa", "Del 1 al 20 de diciembre de 2026", "10h00 a 16h00", 40),
    ("CARCHI", "Carchi", "Tulcán", "Tulcán", "Fuera del ECU 911, Av. Veintimilla", "Del 1 al 20 de diciembre de 2026", "10h00 a 16h00", 41),
    ("SUCUMBÍOS", "Sucumbíos", "Lago Agrio", "Nueva Loja", "Entrada principal de la Dirección Provincial de Sucumbíos del MTDH, oficina cooperante del Equipo", "Desde el 30 de noviembre, de lunes a viernes", "10h00 a 16h00", 42),
    ("SANTA ELENA", "Santa Elena", "Salinas", "José Luis Tamayo", "Av. Carlos Espinoza Larrea (entre calles 4ta. y 5ta.), vía a La Libertad-Salinas", LV, "8h00 a 14h45", 43),
    ("IMBABURA", "Imbabura", "Ibarra", "Ibarra", "Calle 13 de Abril y Quito", LV, "8h00 a 17h00", 44),
    ("IMBABURA", "Imbabura", "Otavalo", "San Luis", "CDI Enrique Garcés, calle Pedro Narváez 7-02 y María Pijal, sector Jacinto Collaguazo, primera etapa", "Lunes a viernes, del 7 al 22 de diciembre", "8h00 a 17h00", 45),
    ("IMBABURA", "Imbabura", "Cotacachi", "Sagrario", "CDI Santa Teresita, calle 24 de Mayo y Salinas", "Lunes a viernes, del 7 al 22 de diciembre", "8h00 a 17h00", 46),
    ("IMBABURA", "Imbabura", "Antonio Ante", "Atuntaqui", "CDI Santa Catalina de Laburé, calle Arturo Pérez y Av. Julio Miguel Aguinaga", "Lunes a viernes, del 7 al 22 de diciembre", "8h00 a 17h00", 47),
    ("MANABÍ", "Manabí", "Portoviejo", "Portoviejo", "Prolongación de la Av. Manabí y Río Amazonas", LV, "8h00 a 14h00", 48),
    ("MANABÍ", "Distrito Tipo A Jama", "Bahía de Caráquez", "Bahía", "Malecón Alberto Santos y 3 de Noviembre", LV, "8h00 a 14h45", 49),
    ("MANABÍ", "Distrito Tipo A Chone", "Chone", "Chone", "Av. Marcos Aray Dueñas, barrio Santa Martha", LV, "8h00 a 14h45", 50),
    ("MANABÍ", "Distrito Tipo A Manta", "Manta", "Los Esteros", "Barrio San Agustín y calle Oliva Miranda, Espacio Integral Familiar (MIES). Código de ubicación: 28M2+V6P", LV, "8h00 a 16h45", None),
]

# Cantón DPA esperado (para validar). Por defecto, la ciudad.
CANTON = {"Bahía de Caráquez": "SUCRE", "Lago Agrio": "LAGO AGRIO", "Calvas": "CALVAS",
          "Francisco de Orellana": "FRANCISCO DE ORELLANA", "Puyo": "PASTAZA", "Nobol": "NOBOL",
          "Santo Domingo": "SANTO DOMINGO", "Quito": "DISTRITO METROPOLITANO DE QUITO","Antonio Ante": "ANTONIO ANTE", "Tena": "TENA"}

# Correcciones: n.º de fila (1..52) -> (lat, lon, método, estado, observación)
OSM = "intersección de calles en OpenStreetMap"
CORR = {
    1: (-2.8988851, -79.0171291, OSM, "Revisar",
        "El enlace del PDF está roto (Google responde 404). Se ubicó el cruce Av. Remigio Crespo Toral y Los Ríos."),
    7: (-1.6588218, -78.660276, OSM, "Revisar",
        "El PDF no trae enlace. Se ubicó el cruce Las Palmeras y Junín."),
    22: (-3.3262779, -79.8033586, OSM, "Revisar",
         "El enlace abre «Plaza San Antonio, Eloy Alfaro y Olmedo» sin coordenadas; se ubicó el cruce Eloy Alfaro y Olmedo."),
    29: ("PLUS:XG6G+4QG:-1.03:-79.46", None, "código Plus del enlace (MIES Quevedo, XG6G+4QG)", "Revisar",
         "El enlace es una ruta generada por ChatGPT (MIES Quevedo, XG6G+4QG); se usó el código Plus."),
    33: (-0.4675821, -76.9872927, OSM, "Revisar",
         "El enlace es una búsqueda sin lugar marcado; se ubicó el cruce Enrique Castillo y Quito."),
    34: ("PLUS:GX7V+59H:-1.49:-78.00", None, "código Plus del enlace (GX7V+59H, Av. Ceslao Marín)", "Revisar",
         "El enlace es una ruta; se usó el código Plus del destino (GX7V+59H)."),
    38: (-2.7385889, -78.848595, OSM, "Revisar",
         "El enlace no es de Google Maps (es una respuesta del «modo IA» de Google). Punto medio de Luis Cordero entre Solano y Serrano."),
    39: (-2.4254893, -79.3373583, OSM, "Revisar",
         "El enlace no es de Google Maps (modo IA de Google). Punto medio de Calle del Zafrero entre Manuel J. Calle y Ángel María Iglesias."),
    47: (0.3029303, -78.2640124, OSM, "Revisar",
         "El enlace del PDF apunta a «CDI Casita de Luz Nina Huasi» en Otavalo, no a Cotacachi. Se ubicó el cruce 24 de Mayo y Salinas."),
    48: (0.3361866, -78.2162663, OSM, "Revisar",
         "El enlace del PDF apunta a «CDI Santa Catalina» en el sur de Quito, no a Atuntaqui. Se ubicó el cruce Arturo Pérez y Av. Julio Miguel Aguinaga."),
    52: ("PLUS:28M2+V6P:-0.96:-80.71", None, "código Plus del PDF (28M2+V6P)", "Ubicado",
         "Sin enlace; ubicado con el código Plus que trae el PDF."),
}
# Observaciones sobre puntos que sí tienen coordenadas en el enlace
OBS = {
    2: ("Revisar", "El enlace marca «Av. de los Cañaris, Gualaceo», no Av. Loja y Av. Sucre."),
    16: ("Revisar", "El enlace marca «Restaurante NOBOL», no la Fundación Amazonas del Ecuador."),
    18: ("Ubicado", "El enlace marca Mi Comisariato; el centro está al frente."),
    30: ("Revisar", "El enlace marca una coordenada suelta; confirmar con la dirección 16 de Octubre y Tres Fundadores."),
    31: ("Revisar", "El enlace marca «Farmacias Mía», no el cruce Armando Arias y Av. Iván Riofrío."),
    40: ("Aproximado", "El enlace es una vista de Street View: es la posición de la cámara, no del local."),
    41: ("Aproximado", "El enlace es una foto del lugar (CACET): posición aproximada."),
    42: ("Aproximado", "El enlace es una foto del lugar (ECU 911 Tulcán): posición aproximada."),
    43: ("Revisar", "El enlace marca la «Unidad de Acción Social del GAD Lago Agrio», no la Dirección Provincial del MTDH."),
}
METODO = {"lugar (!3d!4d)": "lugar marcado en el enlace del PDF", "consulta (q=)": "coordenada del enlace del PDF",
          "busqueda": "coordenada del enlace del PDF", "vista (@)": "centro de la vista del enlace del PDF"}

ABREV = {"AZUAY": "AZU", "BOLÍVAR": "BOL", "CHIMBORAZO": "CHI", "COTOPAXI": "COT", "TUNGURAHUA": "TUN",
         "ESMERALDAS": "ESM", "GUAYAS": "GUA", "SANTO DOMINGO DE LOS TSÁCHILAS": "SDT", "EL ORO": "ORO",
         "LOJA": "LOJ", "LOS RÍOS": "RIO", "MORONA SANTIAGO": "MOR", "ZAMORA CHINCHIPE": "ZAM", "NAPO": "NAP",
         "ORELLANA": "ORE", "PASTAZA": "PAS", "PICHINCHA": "PIC", "CAÑAR": "CAN", "CARCHI": "CAR",
         "SUCUMBÍOS": "SUC", "SANTA ELENA": "STE", "IMBABURA": "IMB", "MANABÍ": "MAN"}


def norm(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().upper()
    return " ".join(s.replace("-", " ").split())


def main(base, dpa_path):
    base = Path(base)
    enl = {int(r["n_enlace"]): r for r in csv.DictReader(open(base / "data/intermedios/enlaces_resueltos.csv", encoding="utf-8"))}
    filas, cont = [], {}
    for i, (prov, dist, ciu, par, dire, dias, hor, ne) in enumerate(PDF, 1):
        ab = ABREV[prov]
        cont[ab] = cont.get(ab, 0) + 1
        enlace = enl[ne]["uri"] if ne else ""
        estado, obs = "Ubicado", ""
        if i in CORR:
            lat, lon, metodo, estado, obs = CORR[i]
            if isinstance(lat, str):
                _, cod, rla, rlo = lat.split(":")
                lat, lon = decodificar_plus(cod, float(rla), float(rlo))
        else:
            r = enl[ne]
            lat, lon = float(r["lat"]), float(r["lon"])
            metodo = METODO[r["metodo"]]
            if i in OBS:
                estado, obs = OBS[i]
        filas.append({
            "id": f"{ab}-{cont[ab]:02d}", "provincia": prov, "prov_distrito": dist, "ciudad": ciu,
            "parroquia_pdf": par, "direccion": dire, "dias_atencion": dias, "horario": hor,
            "enlace_maps": enlace, "lat": round(lat, 6), "lon": round(lon, 6),
            "fuente_coord": metodo, "estado_coord": estado, "observacion": obs,
        })

    # ---- validación con DPA (cantón y provincia) ----
    dpa = gpd.read_file(dpa_path)[["DPA_PARROQ", "DPA_DESPAR", "DPA_DESCAN", "DPA_DESPRO", "geometry"]]
    pts = gpd.GeoDataFrame(filas, geometry=[Point(f["lon"], f["lat"]) for f in filas], crs=4326)
    j = gpd.sjoin(pts, dpa, how="left", predicate="within").drop(columns="index_right")
    j = j[~j.index.duplicated()]
    for k, f in enumerate(filas):
        row = j.iloc[k]
        f["dpa_provincia"] = row["DPA_DESPRO"] if isinstance(row["DPA_DESPRO"], str) else ""
        f["dpa_canton"] = row["DPA_DESCAN"] if isinstance(row["DPA_DESCAN"], str) else ""
        f["dpa_parroquia"] = row["DPA_DESPAR"] if isinstance(row["DPA_DESPAR"], str) else ""
        f["dpa_parroq_cod"] = row["DPA_PARROQ"] if isinstance(row["DPA_PARROQ"], str) else ""
        esperado = norm(CANTON.get(f["ciudad"], f["ciudad"]))
        ok_prov = norm(f["dpa_provincia"]) == norm(f["provincia"])
        ok_can = norm(f["dpa_canton"]) == esperado
        f["valida_dpa"] = "Sí" if ok_prov and ok_can else "No"
        if not (ok_prov and ok_can):
            f["estado_coord"] = "Revisar"
            f["observacion"] = (f["observacion"] + " " if f["observacion"] else "") + \
                f"El punto cae en {f['dpa_canton'] or '¿?'} ({f['dpa_provincia'] or 'fuera de Ecuador'}), no en {f['ciudad']}."

    # ---- salidas ----
    (base / "data").mkdir(exist_ok=True)
    campos = list(filas[0].keys())
    with open(base / "data/centros_acopio.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=campos)
        w.writeheader()
        w.writerows(filas)
    gj = {"type": "FeatureCollection",
          "name": "centros_acopio",
          "metadata": {"fuente": "MTDH – Puntos de Donación 2026 (Puntos_de_Donacion_2026_VF.pdf)",
                       "campaña": "Derechos con Dignidad · Fenómeno El Niño", "corte": "2026-12-10"},
          "features": [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [f["lon"], f["lat"]]},
                        "properties": {k: v for k, v in f.items() if k not in ("lat", "lon")}} for f in filas]}
    (base / "data/centros_acopio.geojson").write_text(json.dumps(gj, ensure_ascii=False, indent=1), encoding="utf-8")
    rev = [f for f in filas if f["estado_coord"] != "Ubicado"]
    with open(base / "docs/revision_coordenadas.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=["id", "provincia", "ciudad", "direccion", "lat", "lon", "estado_coord",
                                           "fuente_coord", "observacion", "enlace_maps"], extrasaction="ignore")
        w.writeheader()
        w.writerows(rev)
    from collections import Counter
    print(len(filas), "centros;", dict(Counter(f["estado_coord"] for f in filas)))
    for f in filas:
        if f["valida_dpa"] == "No" or f["estado_coord"] != "Ubicado":
            print(f["id"], f["ciudad"], f["lat"], f["lon"], f["estado_coord"], "| DPA:", f["dpa_canton"], "|", f["observacion"][:90])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
