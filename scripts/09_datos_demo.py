"""Genera datos FICTICIOS para demostrar el mapa mientras no hay registros reales.

Salida:
  data/demo_ingresos.csv, data/demo_egresos.csv   (el mapa los usa solo si ingresos.csv y egresos.csv están vacíos)
  data/demo_logistica_canton.csv                   (el mapa lo usa solo si logistica_canton.csv no tiene datos)
El mapa lo indica con la etiqueta «Datos ficticios». Al cargar datos reales deja de usarlos solo.
Uso: python -I 09_datos_demo.py <carpeta CENTROS_ACOPIO>
"""
import csv
import json
import random
import sys
from datetime import date, timedelta
from pathlib import Path

PESO = {"Agua": 5, "Alimentos no perecibles": 8, "Enseres del hogar": 2, "Artículos de aseo": 5, "Pañales": 3, "Otros": 0}
CANT = {"Agua": (40, 400), "Alimentos no perecibles": (20, 300), "Enseres del hogar": (5, 60), "Artículos de aseo": (20, 250), "Pañales": (10, 120)}
ORIGEN = ["Ciudadanía", "Empresa privada", "Institución pública", "Organización social", "Cooperación"]
DESTINO = ["Albergue temporal", "Comunidad afectada", "Familias en zona inundada", "Punto de entrega GAD", "Unidad educativa (albergue)"]


def escribir(ruta, filas):
    with open(ruta, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(filas[0]))
        w.writeheader()
        w.writerows(filas)
    print(ruta.name, len(filas))


def main(base):
    base = Path(base)
    rnd = random.Random(2026)
    cat = list(csv.DictReader(open(base / "data/catalogo_articulos.csv", encoding="utf-8-sig")))
    por_cat = {}
    for r in cat:
        por_cat.setdefault(r["categoria"], []).append(r)
    props = [f["properties"] for f in json.loads((base / "data/centros_acopio.geojson").read_text(encoding="utf-8"))["features"]]
    ing, egr = [], []
    inicio = date(2026, 11, 20)
    for n in (p["n"] for p in props):
        for k in range(rnd.randint(2, 5)):  # actas de ingreso por centro
            acta = f"ING-{n:02d}-{k + 1:03d}"
            f = inicio + timedelta(days=rnd.randint(0, 19))
            frente, origen = rnd.choice(["ENOS", "ENOS", "Campaña"]), rnd.choice(ORIGEN)
            for c in rnd.choices(list(PESO), weights=list(PESO.values()), k=rnd.randint(2, 5)):
                a = rnd.choice(por_cat[c])
                q = rnd.randint(*CANT[c])
                ing.append({"n_centro": n, "fecha": f.isoformat(), "frente": frente, "categoria": c, "articulo": a["articulo"],
                            "presentacion": rnd.choice(a["presentaciones"].split("|")), "cantidad": q, "unidad": a["unidad"],
                            "origen": origen, "n_acta": acta, "observacion": "DATO FICTICIO"})
                if rnd.random() < 0.6:  # parte se entrega
                    egr.append({"n_centro": n, "fecha": (f + timedelta(days=rnd.randint(1, 6))).isoformat(), "frente": frente, "categoria": c,
                                "articulo": a["articulo"], "presentacion": ing[-1]["presentacion"], "cantidad": int(q * rnd.uniform(0.3, 0.9)),
                                "unidad": a["unidad"], "destino": rnd.choice(DESTINO), "beneficiarios": rnd.randint(5, 80),
                                "n_acta": f"EGR-{n:02d}-{len(egr) + 1:03d}", "observacion": "DATO FICTICIO"})
    escribir(base / "data/demo_ingresos.csv", ing)
    escribir(base / "data/demo_egresos.csv", egr)

    # logística ficticia: cantones con centro de acopio (más vehículos en capitales provinciales) + algunos cantones vecinos
    con_centro = {p["cod_canton"] for p in props}
    log = list(csv.DictReader(open(base / "data/logistica_canton.csv", encoding="utf-8-sig")))
    for r in log:
        if r["cod_canton"] in con_centro:
            capital = r["cod_canton"].endswith("01")
            r["camionetas_operativas"] = rnd.randint(3, 8) if capital else rnd.randint(1, 4)
            r["camiones_operativos"] = rnd.randint(1, 4) if capital else rnd.randint(0, 2)
        elif rnd.random() < 0.25:
            r["camionetas_operativas"], r["camiones_operativos"] = rnd.randint(0, 2), rnd.randint(0, 1)
        else:
            continue
        r["estado"] = "Dato ficticio"
        r["observacion"] = "DATO FICTICIO"
    escribir(base / "data/demo_logistica_canton.csv", log)


if __name__ == "__main__":
    main(sys.argv[1])
