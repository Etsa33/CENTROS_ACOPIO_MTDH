"""Agrega al mapa las bodegas que no vienen en la matriz de movilización.

Entrada: ../01_auxiliares/bodegas_adicionales.json (una lista con los mismos campos de data/puntos_entrega.geojson, más lat y lon).
Salida: data/puntos_entrega.geojson, con esas bodegas al final y marcadas con «adicional». Se puede repetir: primero quita las anteriores.
No tienen rutas FedEx: el campo «rol» va vacío y por eso no salen en los módulos de rutas.

Orden: 16 -> 17 -> 22.
Uso: python -I scripts/22_bodegas_adicionales.py .
"""
import json
import sys
from pathlib import Path

base = Path(sys.argv[1]).resolve()
ruta = base / "data/puntos_entrega.geojson"
gj = json.loads(ruta.read_text(encoding="utf-8"))
nuevas = json.loads((base.parent / "01_auxiliares/bodegas_adicionales.json").read_text(encoding="utf-8"))
F = [f for f in gj["features"] if not f["properties"].get("adicional")]
campos = set(F[0]["properties"]) | {"adicional", "lat", "lon"}
ids = {f["properties"]["id"] for f in F}
for b in nuevas:
    assert set(b) == campos and b["tipo"] == "Bodega" and b["id"].startswith("B-") and b["id"] not in ids, b
    assert -5.1 < b["lat"] < 1.5 and -92 < b["lon"] < -75, b
    ids.add(b["id"])
    F.append({"type": "Feature", "properties": {k: v for k, v in b.items() if k not in ("lat", "lon")}, "geometry": {"type": "Point", "coordinates": [b["lon"], b["lat"]]}})
gj["features"] = F
ruta.write_text(json.dumps(gj, ensure_ascii=False), encoding="utf-8")
print(len(F), "puntos;", sum(f["properties"]["tipo"] == "Bodega" for f in F), "bodegas")
