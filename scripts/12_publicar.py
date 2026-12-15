"""Arma la capa PÚBLICA de centros de acopio a partir de la interna.

Lee ../01_auxiliares/centros_acopio_interno.geojson (salida de los scripts 04 y 05, con la fuente y la
validación de cada coordenada) y escribe data/centros_acopio.geojson y data/centros_acopio.csv solo con los
campos que usa el mapa: sin validación, observaciones, fuente de la coordenada ni enlaces originales.
Correr al final, después de 04/05/15 (y de cualquier corrección de coordenadas).

Uso: python 12_publicar.py <carpeta CENTROS_ACOPIO>
"""
import sys, json, csv
from pathlib import Path

PUBLICOS = ["id", "n", "provincia", "prov_distrito", "ciudad", "parroquia_pdf", "cod_prov", "provincia_dpa", "cod_canton",
            "canton_dpa", "cod_parroquia", "parroquia_dpa", "tipo_parroquia", "cod_poligono", "direccion",
            "dias_atencion", "horario", "exp_inund", "exp_movma", "lat", "lon"]


def main(base):
    base = Path(base).resolve()
    gj = json.loads((base.parent / "01_auxiliares/centros_acopio_interno.geojson").read_text(encoding="utf-8"))
    if any("exp_inund" not in f["properties"] for f in gj["features"]):
        sys.exit("Falta la exposición a amenazas: correr antes el script 15.")
    feats = []
    for f in sorted(gj["features"], key=lambda f: f["properties"]["n"]):
        p = f["properties"]
        feats.append({"type": "Feature", "geometry": f["geometry"], "properties": {k: p.get(k, "") for k in PUBLICOS}})
    pub = {"type": "FeatureCollection", "name": "centros_acopio",
           "metadata": {"fuente": "MTDH – listado oficial Punto Donaciones 2026", "dpa": "DPA 2026 – Ministerio de Gobierno (MDG)",
                        "corte": gj.get("metadata", {}).get("corte", "")},
           "features": feats}
    (base / "data/centros_acopio.geojson").write_text(json.dumps(pub, ensure_ascii=False, indent=1), encoding="utf-8")
    with open(base / "data/centros_acopio.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=PUBLICOS)
        w.writeheader()
        w.writerows(f["properties"] for f in feats)
    print(len(feats), "centros publicados con", len(PUBLICOS), "campos ->", base / "data")


if __name__ == "__main__":
    main(sys.argv[1])
