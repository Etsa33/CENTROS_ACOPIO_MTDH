"""Codifica con la DPA 2026 (MDG) el stock de kits por provincia (p. ej. Stock_kits_vestimenta_AAAA-MM-DD.xlsx).

Entrada: hoja Stock con fecha_corte, hora_corte, provincia, tipo_kit, stock_disponible, estado_stock.
Salidas:
  - data/stock_kits.csv: lo que lee el mapa.
  - ../01_auxiliares/stock_kits_DPA.xlsx: matriz con códigos DPA y hoja OBSERVACIONES (uso interno).
Uso (entorno geo):
  python -I scripts/14_stock_kits.py . <stock.xlsx> <ORGANIZACION_TERRITORIAL_PARROQUIAL.shp>
"""
import importlib.util
import sys
from pathlib import Path

from openpyxl import Workbook

# reutiliza la lectura, la DPA y el formato del script 13
_spec = importlib.util.spec_from_file_location("s13", Path(__file__).with_name("13_transporte_planificacion.py"))
s13 = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(s13)


def main(base, xlsx, shp):
    base = Path(base).resolve()
    dpa = s13.DPA(shp)
    _, rows = s13.leer(xlsx)
    out, obs = [], []
    for i, r in enumerate(rows, 2):
        cp = dpa.provincia(r["provincia"])
        if not cp:
            obs.append(("STOCK", i, r["provincia"], "Provincia no encontrada en la DPA.")); continue
        n = s13.num(r["stock_disponible"])
        est = str(r.get("estado_stock") or "").strip()
        if n is None:
            obs.append(("STOCK", i, r["provincia"], "Sin cantidad de stock: se tomó como 0.")); n = 0
        if n > 0 and s13.nrm(est) != "DISPONIBLE":
            obs.append(("STOCK", i, r["provincia"], f"Stock {n} con estado «{est}»: confirmar."))
        if n == 0 and s13.nrm(est) == "DISPONIBLE":
            obs.append(("STOCK", i, r["provincia"], "Stock 0 con estado «Disponible»: confirmar."))
        out.append({"fecha_corte": str(r["fecha_corte"])[:10], "hora_corte": str(r.get("hora_corte") or "")[:5],
                    "cod_prov": cp, "provincia_dpa": dpa.prov[cp], "tipo_kit": str(r["tipo_kit"]).strip(),
                    "stock_disponible": n, "estado_stock": est})
    vistas = {(o["cod_prov"], o["tipo_kit"]) for o in out}
    if len(vistas) < len(out):
        obs.append(("STOCK", "", "", "Hay provincias repetidas para el mismo tipo de kit: se suman en el mapa."))
    for cp in sorted(dpa.prov):
        if cp not in {o["cod_prov"] for o in out}:
            obs.append(("STOCK", "", dpa.prov[cp], "Provincia sin dato de stock."))

    s13.escribir_csv(base / "data/stock_kits.csv", out, ["fecha_corte", "hora_corte", "cod_prov", "provincia_dpa", "tipo_kit",
                                                         "stock_disponible", "estado_stock"])
    wb = Workbook(); wb.remove(wb.active)
    s13.hoja(wb, "STOCK", out, [("Fecha de corte", "fecha_corte", 12), ("Hora", "hora_corte", 8), ("Cód. provincia (DPA)", "cod_prov", 10),
             ("Provincia (DPA)", "provincia_dpa", 26), ("Tipo de kit", "tipo_kit", 14), ("Stock disponible", "stock_disponible", 12),
             ("Estado", "estado_stock", 20)], "454193")
    s13.hoja(wb, "OBSERVACIONES", obs, [("Matriz", 0, 12), ("Fila en el Excel original", 1, 10), ("Registro", 2, 30), ("Observación", 3, 60)], "B45309")
    dest = base.parent / "01_auxiliares/stock_kits_DPA.xlsx"
    wb.save(dest)
    print(f"Stock: {len(out)} provincias · {sum(o['stock_disponible'] for o in out)} kits · {len(obs)} observaciones -> {dest}")
    for o in obs:
        print("  ", o)


if __name__ == "__main__":
    main(*sys.argv[1:4])
