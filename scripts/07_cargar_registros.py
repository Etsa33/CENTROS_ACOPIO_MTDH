"""Carga al mapa las matrices de registro llenas (una o varias, p. ej. una por provincia).

Lee las hojas INGRESOS, EGRESOS y LOGISTICA de cada .xlsx de la carpeta indicada y escribe:
  data/ingresos.csv, data/egresos.csv  (sin nombres de encargados: no se publican)
  data/logistica_canton.csv            (suma por cantón; si dos archivos reportan el mismo cantón, gana el de fecha de corte más reciente)
La hoja ENCARGADOS no se publica; queda solo en las matrices.

Uso (entorno conda geo): python -I 07_cargar_registros.py <carpeta CENTROS_ACOPIO> <carpeta con matrices llenas>
"""
import sys
from pathlib import Path

import pandas as pd

ING = {"N.º centro": "n_centro", "Fecha de ingreso": "fecha", "Tipo de acopio (ENOS / Campaña)": "tipo_acopio", "Categoría": "categoria",
       "Descripción del bien": "descripcion", "Cantidad": "cantidad", "Unidad": "unidad", "Origen / donante": "origen",
       "N.º de acta de ingreso": "n_acta", "Observación": "observacion"}
EGR = {"N.º centro": "n_centro", "Fecha de egreso": "fecha", "Tipo de acopio (ENOS / Campaña)": "tipo_acopio", "Categoría": "categoria",
       "Descripción del bien": "descripcion", "Cantidad": "cantidad", "Unidad": "unidad",
       "Destino (lugar, albergue o comunidad)": "destino", "Beneficiarios (n.º de familias)": "beneficiarios",
       "N.º de acta de entrega / egreso": "n_acta", "Observación": "observacion"}


def leer(archivo, hoja, mapa):
    df = pd.read_excel(archivo, sheet_name=hoja, header=4)
    df = df[list(mapa)].rename(columns=mapa)
    df = df[df["n_centro"].notna()]
    df["n_centro"] = pd.to_numeric(df["n_centro"], errors="coerce").astype("Int64")
    df["fecha"] = pd.to_datetime(df["fecha"], errors="coerce", dayfirst=True).dt.strftime("%Y-%m-%d")
    df["archivo"] = archivo.name
    return df


def main(base, carpeta):
    base, carpeta = Path(base), Path(carpeta)
    ing, egr, log = [], [], []
    for f in sorted(carpeta.glob("*.xlsx")):
        if f.name.startswith("~$"):
            continue
        ing.append(leer(f, "INGRESOS", ING))
        egr.append(leer(f, "EGRESOS", EGR))
        g = pd.read_excel(f, sheet_name="LOGISTICA", header=4, dtype={"Cód. provincia": str, "Cód. cantón": str})
        g = g[g["Camionetas operativas"].notna() | g["Camiones operativos"].notna()]
        log.append(g)
        print(f.name, "ingresos:", len(ing[-1]), "egresos:", len(egr[-1]), "cantones con logística:", len(g))
    for nombre, partes in (("ingresos", ing), ("egresos", egr)):
        df = pd.concat(partes) if partes else pd.DataFrame()
        sin_acta = int(df["n_acta"].isna().sum()) if len(df) else 0
        df.drop(columns="archivo", errors="ignore").to_csv(base / f"data/{nombre}.csv", index=False, encoding="utf-8-sig")
        print(f"data/{nombre}.csv: {len(df)} registros ({sin_acta} sin N.º de acta)")
    plantilla = pd.read_csv(base / "data/logistica_canton.csv", dtype=str, encoding="utf-8-sig")
    if log:
        g = pd.concat(log)
        g["Fecha de corte"] = pd.to_datetime(g["Fecha de corte"], errors="coerce", dayfirst=True)
        g = g.sort_values("Fecha de corte").drop_duplicates("Cód. cantón", keep="last").set_index("Cód. cantón")
        for i, r in plantilla.iterrows():
            if r["cod_canton"] in g.index:
                x = g.loc[r["cod_canton"]]
                plantilla.loc[i, "camionetas_operativas"] = "" if pd.isna(x["Camionetas operativas"]) else str(int(x["Camionetas operativas"]))
                plantilla.loc[i, "camiones_operativos"] = "" if pd.isna(x["Camiones operativos"]) else str(int(x["Camiones operativos"]))
                plantilla.loc[i, "estado"] = "Levantado" + (f" ({x['Fecha de corte']:%d/%m/%Y})" if pd.notna(x["Fecha de corte"]) else "")
    plantilla.to_csv(base / "data/logistica_canton.csv", index=False, encoding="utf-8-sig")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
