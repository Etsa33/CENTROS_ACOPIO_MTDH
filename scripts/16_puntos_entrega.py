"""Puntos de entrega y/o partida (direcciones provinciales y bodegas), rutas FedEx y Artículos SENAE.

Entradas:
  - Matriz_Movilización_retiro_y_entrega_ actualizada.xlsx: hojas «Puntos focales y ubicaciones» y «Rutas» (antes «Rutas FedEx»).
  - Registro_bienes_por_provincia_y_transporte_15al22.xlsx: hoja «Base de entrega» (la que alimenta la Consulta).
Salidas (públicas, sin nombres ni teléfonos de contacto y sin el artículo o concepto):
  - data/puntos_entrega.geojson: 25 puntos (23 direcciones provinciales y 2 bodegas).
  - data/rutas_fedex.csv: ruta, punto de partida, retiro adicional, punto de entrega, fechas y vehículo.
  - data/articulos_senae.csv: cantidad registrada por provincia, tipo de registro, transporte y punto de retiro.
  - data/articulos_senae_detalle.csv: base completa de la Consulta (todas las provincias) para la descarga en Excel.
Uso:
  python -I scripts/16_puntos_entrega.py . <Matriz_Movilizacion.xlsx> <Registro_bienes.xlsx>
"""
import csv
import json
import sys
import unicodedata
import warnings
from collections import defaultdict
from pathlib import Path

from openpyxl import load_workbook

warnings.simplefilter("ignore")
CORTE = "2026-12-15"

# Coordenadas de los enlaces de Google Maps de «Puntos focales y ubicaciones» (resueltos el 14/12/2026):
# coordenada del enlace, o su código plus decodificado. Sin coordenada en el enlace: la del centro de acopio
# con la misma dirección o, en Ambato, el Centro Comercial Caracol en OpenStreetMap.
COORD = {
    "Azuay": (-2.899113, -79.017078),           # código plus 4X2M+953
    "Bolívar": (-1.589934, -78.997841),
    "Carchi": (0.821782, -77.702977),
    "Cañar": (-2.738551, -78.848648),
    "Chimborazo": (-1.658384, -78.660029),
    "Cotopaxi": (-0.945762, -78.611891),        # código plus 393Q+M6X
    "El Oro": (-3.264587, -79.967422),          # código plus P2PM+528
    "Esmeraldas": (0.968702, -79.652556),
    "Guayas": (-2.16212, -79.897987),           # Edificio Gobierno Zonal (centro de acopio 13)
    "Imbabura": (0.364908, -78.120896),
    "Loja": (-4.004149, -79.205359),
    "Los Ríos": (-1.799788, -79.536797),        # código plus 6F27+37P
    "Manabí": (-1.044087, -80.470672),          # código plus XG4H+9P8
    "Morona Santiago": (-2.294689, -78.116638),
    "Napo": (-1.00132, -77.813772),
    "Orellana": (-0.465305, -76.988306),
    "Pastaza": (-1.487314, -78.007362),
    "Pichincha": (-0.204909, -78.491245),       # Av. 6 de Diciembre y Wilson (centro de acopio 35)
    "Santa Elena": (-2.228936, -80.924185),     # centro de acopio 44; coincide con el enlace del 15/12 (a menos de 20 m)
    "Santo Domingo": (-0.2568141, -79.1801437), # enlace agregado el 15/12/2026
    "Sucumbíos": (0.089927, -76.888382),        # Dirección Provincial (centro de acopio 43)
    "Tungurahua": (-1.2384464, -78.6336349),    # Centro Comercial Caracol (OpenStreetMap)
    "Zamora Chinchipe": (-4.066687, -78.956377),
    "Bodega de Guayaquil": (-2.162393, -79.928535),
    "Bodega de Quito (Tablón)": (-0.270985, -78.531841),
}
# dirección cuando la matriz no la trae (centro de acopio de la misma provincia)
DIR_FALTA = {"Santa Elena": "Av. Carlos Espinoza Larrea (entre calles 4ta. y 5ta.), vía a La Libertad-Salinas",
             "Santo Domingo": "Vía a Quevedo km 1, sector Parque de la Madre",
             "Bodega de Guayaquil": "MIES, Av. Carlos Julio Arosemena, Guayaquil",
             "Bodega de Quito (Tablón)": "Bodega del MTDH, sector El Tablón, Quito"}
# nombres de la Base de entrega que corresponden a una dirección provincial
ALIAS = {"Planta Central (Quito)": "Pichincha", "Quito (Planta Central)": "Pichincha", "Bodega de Manabí (Portoviejo)": "Manabí",
         "Bodega de Azuay (Cuenca)": "Azuay", "Bodega de El Oro (Machala)": "El Oro"}


def norm(s):
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "")) if unicodedata.category(c) != "Mn").lower().strip()


def main(base, mov, bienes):
    base = Path(base).resolve()
    # códigos DPA de provincia (mismos nombres que usa el mapa)
    cod = {}
    for f in json.loads((base / "data/dpa_provincias.geojson").read_text(encoding="utf-8"))["features"]:
        q = f["properties"]; cod[norm(q["DPA_DESPRO"])] = (q["DPA_PROVIN"], q["DPA_DESPRO"])
    def dpa(p):
        n = norm(p); k = [v for c, v in cod.items() if c == n or c.startswith(n + " ")]
        assert len(k) == 1, p; return k[0]

    m = load_workbook(mov, data_only=True)
    w = m["Puntos focales y ubicaciones"]
    assert [w.cell(6, c).value for c in (2, 3, 6)] == ["Provincia", "Punto de entrega", "Dirección exacta de entrega"]
    puntos, ids = {}, {}
    for i in range(7, 30):  # direcciones provinciales (no se leen nombres ni teléfonos: columnas D y E)
        prov, ciudad, dire = w.cell(i, 2).value, w.cell(i, 3).value, w.cell(i, 6).value
        c, pd = dpa(prov)
        dire = " ".join(str(dire or "").replace("Oficina 1:", "").split())
        puntos[prov] = dict(id=f"DP-{c}", nombre=f"Dirección Provincial de {prov}", tipo="Dirección provincial", ciudad=ciudad.split(" (")[0],
                            cod_prov=c, provincia_dpa=pd, direccion=dire or DIR_FALTA[prov])
        ids[norm(ciudad)] = ids[norm(prov)] = prov
    assert w.cell(32, 2).value == "Punto de partida"
    for i in range(33, 39):
        n, ciudad = w.cell(i, 2).value.strip(), w.cell(i, 3).value
        if n.startswith("Dirección Provincial de "):
            assert n[24:] in puntos, n; ids[norm(n)] = n[24:]; continue
        c, pd = dpa("Guayas" if "Guayaquil" in n else "Pichincha")
        puntos[n] = dict(id="B-" + ("GYE" if "Guayaquil" in n else "UIO"), nombre=n, tipo="Bodega", ciudad=ciudad, cod_prov=c, provincia_dpa=pd,
                         direccion=w.cell(i, 6).value or DIR_FALTA[n])
        ids[norm(n)] = n
    for a, p in ALIAS.items(): ids[norm(a)] = p
    assert len(puntos) == 25 and set(puntos) == set(COORD), set(puntos) ^ set(COORD)
    pid = lambda n: puntos[ids[norm(n)]]["id"]

    # rutas FedEx (sin la lista de bienes ni los contactos: columnas J, O, P y Q)
    w = m["Rutas" if "Rutas" in m.sheetnames else "Rutas FedEx"]
    cab = [w.cell(6, c).value for c in range(2, 15)]
    assert cab[:9] == ["N.º", "Ruta", "Punto de partida", "Fecha de partida", "Retiro adicional de kits", "Provincia", "Punto de entrega", "Fecha de entrega",
                       "Bienes y artículos que se llevan"] and cab[9:12] == ["Tipo de vehículo", "N.º de vehículos", "Volumen (m³)"], cab
    rutas = []
    for r in w.iter_rows(min_row=7, min_col=2, max_col=14, values_only=True):
        if not isinstance(r[0], (int, float)): continue
        ent = puntos[ids[norm(r[5])]]
        rutas.append(dict(n=int(r[0]), ruta=r[1], partida=pid(r[2]), fecha_partida=r[3].date().isoformat(),
                          retiro_adicional="" if r[4] in (None, "—") else pid(r[4]), cod_prov=ent["cod_prov"], provincia_dpa=ent["provincia_dpa"],
                          entrega=ent["id"], fecha_entrega=r[7].date().isoformat(), vehiculo=r[9], n_vehiculos=int(r[10]),
                          volumen_m3=round(float(r[11]), 3), peso_kg=round(float(r[12]), 1)))
    for p in puntos.values():
        sale = any(x["partida"] == p["id"] or x["retiro_adicional"] == p["id"] for x in rutas)
        llega = p["tipo"] != "Bodega"
        p["rol"] = "Punto de entrega y de partida" if sale and llega else "Punto de partida" if sale else "Punto de entrega"

    # Artículos SENAE: hoja «Base de entrega» (filas de la Consulta), sin el artículo o concepto
    b = load_workbook(bienes, data_only=True)["Base de entrega"]
    cab = [b.cell(7, c).value for c in range(2, 13)]
    assert cab[0] == "Provincia / punto de stock" and cab[1] == "Tipo de registro" and cab[3] == "Cantidad registrada" and cab[8] == "TRANSPORTE" and cab[10] == "Punto de retiro", cab
    assert [b.cell(7, c).value for c in (4, 6, 7, 12, 13, 14, 15, 16, 17, 18)] == ["Artículo o concepto", "Fuente", "Observación", "Punto de retiro", "Fecha de retiro",
        "Punto de entrega", "Fecha de entrega", "Tipo de vehículo", "Estado de entrega (seguimiento)", "Fecha de entrega vigente"]
    suma, filas, detalle = defaultdict(float), 0, []
    dia = lambda v: v.date().isoformat() if hasattr(v, "date") else ("" if v in (None, "—") else str(v))
    txt = lambda v: "" if v in (None, "—") else str(v).strip()
    for r in b.iter_rows(min_row=8, min_col=2, max_col=18, values_only=True):
        if not r[0]: continue
        filas += 1
        # base completa para la descarga en Excel (la Consulta sin elegir provincia): sin contactos
        c, pd = dpa(r[0])
        detalle.append(dict(n=filas, cod_prov=c, provincia_dpa=pd, tipo_registro=r[1], articulo=r[2], cantidad=r[3] if isinstance(r[3], (int, float)) else "",
                            fuente=txt(r[4]), observacion=txt(r[5]), transporte=r[8], ruta=txt(r[9]),
                            punto_retiro=txt(r[10]), id_retiro="" if r[10] in (None, "—") else pid(r[10]), fecha_retiro=dia(r[11]),
                            punto_entrega=txt(r[12]), id_entrega="" if r[12] in (None, "—") else pid(r[12]), fecha_entrega=dia(r[13]),
                            tipo_vehiculo=txt(r[14]), estado_entrega=txt(r[15]), entrega_vigente=dia(r[16])))
        t = "Camión FedEx" if r[8] == "Camión FedEx" else "Ya enviado" if r[8] == "Ya enviado" else "No se transporta"
        assert t != "No se transporta" or str(r[8]).startswith("No se transporta"), r[8]
        ret = "" if r[10] in (None, "—") else pid(r[10])
        suma[(*dpa(r[0]), r[1], t, ret)] += r[3] if isinstance(r[3], (int, float)) else 0
    art = [dict(cod_prov=k[0], provincia_dpa=k[1], tipo_registro=k[2], transporte=k[3], punto_retiro=k[4], cantidad=int(v) if v == int(v) else v)
           for k, v in sorted(suma.items())]

    gj = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {**p, "fecha_corte": CORTE}, "geometry": {"type": "Point", "coordinates": [COORD[k][1], COORD[k][0]]}}
        for k, p in sorted(puntos.items(), key=lambda x: x[1]["id"])]}
    (base / "data/puntos_entrega.geojson").write_text(json.dumps(gj, ensure_ascii=False), encoding="utf-8")
    for nom, filas_ in (("rutas_fedex.csv", rutas), ("articulos_senae.csv", art), ("articulos_senae_detalle.csv", detalle)):
        with open(base / "data" / nom, "w", encoding="utf-8", newline="") as f:
            d = csv.DictWriter(f, fieldnames=list(filas_[0])); d.writeheader(); d.writerows(filas_)
    tot = defaultdict(float)
    for a in art: tot[a["transporte"]] += a["cantidad"]
    print(f"{len(puntos)} puntos · {len(rutas)} rutas · {filas} registros de la Base de entrega · {len(art)} filas agregadas · totales {dict(tot)}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
