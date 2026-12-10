# Centros de Acopio · Fenómeno El Niño

Mapa web (Leaflet, estático) de los centros de acopio / puntos de donación del Ministerio de Trabajo y
Desarrollo Humano (MTDH). Usa la misma línea gráfica del Geoportal MTDH de gestión de riesgos y está
pensado para integrarse después como un módulo más de ese geoportal.

Elaboración: DGID – SGDE – MTDH. Corte: 10 de diciembre de 2026.

## Funciones

- Filtros por **provincia, cantón y parroquia** (DPA 2026 – MDG) y buscador por dirección.
- **Selección por polígono o rectángulo** dibujado en el mapa (se combina con los filtros).
- **Descarga en Excel** con el formato de la matriz `PUNTOS_DONACION` (mismas 26 columnas, grupos y
  colores) más el bloque de validación, y una hoja `INGRESOS_EGRESOS`. Descarga lo filtrado o seleccionado.
- Indicadores: centros de acopio, ingresos y egresos (por centro, cuando se levante la información).
- Logística operativa (camionetas y camiones) por provincia y cantón.
- Puntos coloreados por centro o por estado de validación de la coordenada.

## Publicar en GitHub Pages

1. Crear el repositorio (p. ej. `CENTROS_ACOPIO`) y subir **todo el contenido de esta carpeta**.
2. *Settings → Pages → Deploy from a branch → `main` / root*.
3. El mapa queda en `https://<usuario>.github.io/CENTROS_ACOPIO/`.

Para verlo en local: `python -m http.server 8000` y abrir `http://localhost:8000`.

## Estructura

| Ruta | Contenido |
|---|---|
| `index.html`, `assets/` | Página, estilos y lógica del mapa |
| `data/centros_acopio.geojson` | **Capa que usa el mapa** (52 centros, campos de la matriz + validación) |
| `data/centros_acopio.csv` | La misma tabla para revisar |
| `data/logistica_canton.csv` | **Por llenar:** encargado, camionetas y camiones operativos por cantón (224 cantones) |
| `data/movimientos.csv` | **Por llenar:** ingresos y egresos por centro (`n_centro` = N.º de la matriz), con n.º de acta |
| `data/dpa_provincias.geojson` | Límites provinciales (DPA MDG 17.07.2026) |
| `data/intermedios/` | Enlaces del PDF, resolución y caché de consultas a OpenStreetMap |
| `docs/fuentes/` | PDF oficial |
| `docs/validacion_parroquia_calles.csv` | Resultado de la validación por parroquia y calles |
| `scripts/` | Procesamiento reproducible |

### Cómo llenar los movimientos

`data/movimientos.csv`, una fila por movimiento:

```
n_centro,fecha,tipo,descripcion,cantidad,unidad,n_acta,observacion
49,2026-12-11,Ingreso,Agua embotellada,120,paquetes,ACTA-001,
49,2026-12-12,Egreso,Agua embotellada,80,paquetes,ACTA-002,Entrega a albergue
```

## Procesamiento

```
python -I scripts/04_construir_centros.py . <matriz.xlsx> ../GEOPORTAL_MTDH/data/dpa_parroquias.geojson   # entorno geo
python -I scripts/05_validar_parroquia_calles.py .
```

- **04** lee la matriz `Puntos_de_Donacion_2026_DPA_coordenadas.xlsx` (hoja `PUNTOS_DONACION`), completa o
  corrige las coordenadas de 6 centros (diccionario `CORR`) y recalcula el cruce con los polígonos DPA.
- **05** consulta OpenStreetMap: parroquia urbana que contiene el punto y distancia del punto a las calles
  que nombra la dirección. Guarda caché en `data/intermedios/`; si se corta, al volver a correrlo retoma.
- 01–03 (extracción de enlaces del PDF y cruces de calles en OSM) se usaron para las correcciones.
