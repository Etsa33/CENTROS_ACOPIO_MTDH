# Centros de Acopio · Fenómeno El Niño

Mapa web (Leaflet, estático) de los centros de acopio / puntos de donación del Ministerio de Trabajo y
Desarrollo Humano (MTDH). Usa la misma línea gráfica del Geoportal MTDH de gestión de riesgos y está
pensado para integrarse después como un módulo más de ese geoportal.

Elaboración: DGID – SGDE – MTDH. Corte: 10 de diciembre de 2026.

## Funciones

- Filtros por **provincia, cantón y parroquia** (DPA 2026 – MDG), desde el panel o con clic en el mapa, y buscador.
- Puntos **agrupados** cuando están cerca; **selección por polígono o rectángulo** dibujado en el mapa.
- Indicadores: centros de acopio y logística operativa (camionetas y camiones) según el filtro.
- **Ingresos y egresos por categoría** (barras verticales) y por artículo de la categoría elegida, con
  las categorías de la campaña «Juntos ante el Fenómeno de El Niño»: agua, alimentos no perecibles,
  enseres del hogar, artículos de aseo y pañales.
- **Descarga en Excel** con el formato de la matriz `PUNTOS_DONACION` y hojas `INGRESOS` y `EGRESOS`.
- La validación de la coordenada se muestra dentro de la ficha de cada centro.

> **Datos ficticios:** mientras `data/ingresos.csv` y `data/egresos.csv` no tengan registros, el mapa usa
> `data/demo_ingresos.csv` y `data/demo_egresos.csv` (generados por el script 09) y lo indica con una
> etiqueta roja «DATOS FICTICIOS». Al cargar datos reales, el mapa deja de usarlos solo.

## Publicar en GitHub Pages

1. Crear el repositorio (p. ej. `CENTROS_ACOPIO`) y subir **todo el contenido de esta carpeta**.
2. *Settings → Pages → Deploy from a branch → `main` / root*.
3. El mapa queda en `https://<usuario>.github.io/CENTROS_ACOPIO/`.

Para verlo en local: `python -m http.server 8000` y abrir `http://localhost:8000`.

## Estructura

| Ruta | Contenido |
|---|---|
| `index.html`, `assets/` | Página, estilos y lógica del mapa |
| `data/centros_acopio.geojson` | **Capa que usa el mapa** (51 centros del listado oficial «Punto Donaciones 2026-1», campos de la matriz + validación) |
| `data/centros_acopio.csv` | La misma tabla para revisar |
| `data/ingresos.csv`, `data/egresos.csv` | Registros reales (se llenan con el script 07) |
| `data/demo_ingresos.csv`, `data/demo_egresos.csv` | Datos ficticios de demostración |
| `data/catalogo_articulos.csv` | Categorías, artículos, presentaciones y unidades |
| `data/logistica_canton.csv` | Camionetas y camiones operativos por cantón (224 cantones) |
| `data/dpa_*.geojson` | Límites de provincias, cantones y parroquias (DPA MDG 17.07.2026) |
| `data/intermedios/` | Enlaces del PDF, resolución y caché de consultas a OpenStreetMap |
| `docs/Matriz_registro_centros_acopio.xlsx` | **Matriz para solicitar los registros** a las provincias |
| `docs/validacion_parroquia_calles.csv` | Resultado de la validación por parroquia y calles |
| `scripts/` | Procesamiento reproducible |

## Procesamiento

```
python -I scripts/04_construir_centros.py . <matriz.xlsx> ../GEOPORTAL_MTDH/data/dpa_parroquias.geojson [<complemento DPA.xlsx>]   # entorno geo
python -I scripts/05_validar_parroquia_calles.py .
python -I scripts/06_matriz_registros.py .                 # matriz en blanco para solicitar registros
python -I scripts/07_cargar_registros.py . <carpeta con matrices llenas>
python -I scripts/08_coordenadas_calles.py . <matriz.xlsx>  # copia de la matriz con coordenadas según calles
python -I scripts/09_datos_demo.py .                        # datos ficticios (ingresos, egresos y logística)
python -I scripts/10_revision_interna.py . ../01_auxiliares/geo_centros_acopio.xlsx <matriz_calles.xlsx>   # revisión interna
```

La descarga en Excel del mapa es **pública**: lleva datos del centro, DPA, dirección, latitud, longitud y enlace a
Google Maps, sin observaciones técnicas. Las observaciones de validación van solo al Excel interno (script 10).

- **04** lee la matriz `Puntos_de_Donacion_2026_DPA_coordenadas.xlsx`, completa o corrige coordenadas
  (diccionario `CORR`) y recalcula el cruce con los polígonos DPA.
- **05** consulta OpenStreetMap: parroquia urbana que contiene el punto y distancia a las calles de la dirección.
- **06** genera la matriz de registro: ENCARGADOS (ENOS y Campaña, uso interno), INGRESOS, EGRESOS (con
  N.º de acta, categoría y artículo en listas desplegables) y LOGISTICA por cantón.
- **07** junta las matrices llenas y escribe `ingresos.csv`, `egresos.csv` y `logistica_canton.csv`, sin datos personales.
- **08** propone coordenadas por el cruce de las calles de la dirección para los centros que no coinciden.
- 01–03 (extracción de enlaces del PDF y cruces de calles en OSM) se usaron para las primeras correcciones.
