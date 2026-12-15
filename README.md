# Centros de Acopio · Fenómeno El Niño

Mapa web (Leaflet, estático) de los centros de acopio / puntos de donación del Ministerio de Trabajo y
Desarrollo Humano (MTDH). Usa la misma línea gráfica del Geoportal MTDH de gestión de riesgos y está
pensado para integrarse después como un módulo más de ese geoportal.

Elaboración: DGID – SGDE – MTDH. Corte: 11 de diciembre de 2026.

## Funciones

- Filtros por **provincia, cantón y parroquia** (DPA 2026 – MDG), desde el panel o con clic en el mapa, y buscador.
- Puntos **agrupados** cuando están cerca; **selección por polígono o rectángulo** dibujado en el mapa.
- Indicadores: centros de acopio y logística operativa (camionetas y camiones) según el filtro.
- **Ingresos y egresos por categoría** (barras verticales) y por artículo de la categoría elegida, con
  las categorías de la campaña «Juntos ante el Fenómeno de El Niño»: agua, alimentos no perecibles,
  enseres del hogar, artículos de aseo y pañales.
- **Descarga en Excel** con el formato de la matriz `PUNTOS_DONACION` y hojas `STOCK` y `TRANSPORTE`.
- **Ruta óptima** entre dos lugares (se abre en Google Maps, sin clave) y botón **Mi ubicación** (necesita `https` o `localhost`).
- **Exposición a amenazas** de cada centro (inundaciones y movimientos en masa, hasta 200 m, categoría más alta) en la ficha y en el Excel.
- **Descarga del mapa** en PNG e impresión, con indicadores, leyenda y fuentes.
- **Mapas base:** OpenStreetMap, Calles, Oscuro y Satélite. Google Maps exige clave de API con facturación.
- **Capas de amenaza** (apagadas al inicio): alerta meteorológica del INAMHI, susceptibilidad a inundaciones y a movimientos en masa.
- La validación de las coordenadas es **de uso interno**: no aparece en el mapa ni en los datos publicados.

> **Sin datos ficticios:** mientras `data/ingresos.csv` y `data/egresos.csv` no tengan registros, el mapa muestra
> los ingresos y egresos en 0.

## Publicar en GitHub Pages

1. Crear el repositorio (p. ej. `CENTROS_ACOPIO`) y subir **todo el contenido de esta carpeta**.
2. *Settings → Pages → Deploy from a branch → `main` / root*.
3. El mapa queda en `https://<usuario>.github.io/CENTROS_ACOPIO/`.

Para verlo en local: `python -m http.server 8000` y abrir `http://localhost:8000`.

## Estructura

| Ruta | Contenido |
|---|---|
| `index.html`, `assets/` | Página, estilos y lógica del mapa |
| `data/centros_acopio.geojson` | **Capa que usa el mapa** (53 centros del listado oficial «Punto Donaciones 2026-1»; solo campos públicos, script 12) |
| `data/centros_acopio.csv` | La misma tabla para revisar |
| `data/ingresos.csv`, `data/egresos.csv` | Registros reales (se llenan con el script 07) |
| `data/catalogo_articulos.csv` | Categorías, artículos, presentaciones y unidades |
| `data/transporte.csv` | Camionetas y camiones disponibles, operativos y no operativos por dirección provincial o distrital (script 13) |
| `data/planificacion.csv`, `data/planificacion_items.csv` | Kits e ítems planificados por parroquia y sector: entrega del MTDH (script 13) |
| `data/stock_kits.csv` | Stock de kits por provincia (script 14) |
| `data/puntos_entrega.geojson`, `data/rutas_fedex.csv`, `data/articulos_senae.csv`, `data/articulos_senae_detalle.csv` | Puntos de entrega y/o partida (direcciones provinciales y bodegas), rutas FedEx y Artículos SENAE por provincia, tipo de registro y transporte (script 16; sin contactos). El detalle, con el artículo o concepto, es la base completa de la Consulta y va en la hoja ARTICULOS_SENAE de la descarga en Excel |
| `data/advertencia_inamhi.geojson` | Alerta del INAMHI. Para actualizarla, reemplazar el archivo con los mismos campos (`no`, `type`, `start`, `end`, `level`) y el número y las fechas en las fuentes de `index.html`; la leyenda se actualiza sola |
| `data/susc_*` | Susceptibilidad a inundaciones y a movimientos en masa, a partir de `GEOPORTAL_MTDH/data` y de las capas originales (script 15); las categorías debajo de media van apagadas |
| `data/dpa_*.geojson` | Límites de provincias, cantones y parroquias (DPA MDG 17.07.2026), simplificados como cobertura sin huecos ni traslapes (script 11) |
| `docs/Matriz_registro_centros_acopio.xlsx` | **Matriz para solicitar los registros** a las provincias |
| `scripts/` | Procesamiento reproducible |

## Procesamiento

```
python -I scripts/04_construir_centros.py . <matriz.xlsx> ../GEOPORTAL_MTDH/data/dpa_parroquias.geojson [<complemento DPA.xlsx>]   # entorno geo
python -I scripts/05_validar_parroquia_calles.py .
python -I scripts/06_matriz_registros.py .                 # matriz en blanco para solicitar registros
python -I scripts/07_cargar_registros.py . <carpeta con matrices llenas>
python -I scripts/08_coordenadas_calles.py . <matriz.xlsx>  # copia de la matriz con coordenadas según calles
python -I scripts/10_revision_interna.py . ../01_auxiliares/geo_centros_acopio.xlsx <matriz_calles.xlsx>   # revisión interna
python -I scripts/11_dpa_topologia.py . "<ORGANIZACION_TERRITORIAL_PARROQUIAL.shp del MDG>" 100   # capas DPA limpias (entorno geo)
python -I scripts/15_exposicion_amenazas.py . <zonas_susceptibles_a_inundaciones.shp> <movma_2011.shp> ../GEOPORTAL_MTDH/data   # exposición a 200 m y capas bajas (entorno geo; antes del 12)
python -I scripts/12_publicar.py .                          # capa pública data/centros_acopio.* (correr al final)
python -I scripts/13_transporte_planificacion.py . <base_transporte.xlsx> <planificacion_territorial.xlsx> "<ORGANIZACION_TERRITORIAL_PARROQUIAL.shp>"   # transporte y planificación con DPA MDG (entorno geo)
python -I scripts/14_stock_kits.py . <stock_kits.xlsx> "<ORGANIZACION_TERRITORIAL_PARROQUIAL.shp>"   # stock de kits (entorno geo)
python -I scripts/16_puntos_entrega.py . <Matriz_Movilizacion_retiro_y_entrega.xlsx> <Registro_bienes_por_provincia_y_transporte.xlsx>   # puntos de entrega y/o partida, rutas y Artículos SENAE
```

**Interno y público.** Los scripts 04, 05, 08 y 10 trabajan con `../01_auxiliares/centros_acopio_interno.geojson`
(fuera del repositorio: fuente y validación de cada coordenada); los intermedios (enlaces del PDF, cruces y caché de
OpenStreetMap) están en `../01_auxiliares/centros_acopio_intermedios/`. El 12 arma `data/centros_acopio.geojson` y `.csv`
solo con los campos que usa el mapa. La descarga en Excel del mapa lleva datos del centro, DPA, dirección,
latitud, longitud y enlace a Google Maps, sin observaciones técnicas.

- **04** lee la matriz `Puntos_de_Donacion_2026_DPA_coordenadas.xlsx`, completa o corrige coordenadas
  (diccionario `CORR`) y recalcula el cruce con los polígonos DPA.
- **05** consulta OpenStreetMap: parroquia urbana que contiene el punto y distancia a las calles de la dirección.
- **06** genera la matriz de registro: ENCARGADOS (ENOS y Campaña, uso interno), INGRESOS, EGRESOS (con
  N.º de acta, categoría y artículo en listas desplegables) y LOGISTICA por cantón.
- **07** junta las matrices llenas y escribe `ingresos.csv` y `egresos.csv`, sin datos personales.
- **13** codifica con la DPA MDG el transporte y la planificación; deja la matriz y sus observaciones en `../01_auxiliares/transporte_planificacion_DPA.xlsx`.
- **14** codifica el stock de kits por provincia; su matriz queda en `../01_auxiliares/stock_kits_DPA.xlsx`.
- **16** lee «Puntos focales y ubicaciones» y «Rutas FedEx» de la matriz de movilización y la «Base de entrega» del registro de bienes. Las coordenadas de los enlaces de Google Maps están en el diccionario `COORD` (sin enlace: Santa Elena y Santo Domingo usan su centro de acopio). No publica nombres ni teléfonos.
- **15** calcula la exposición con las capas originales; el detalle (categoría en el punto, a 200 m y distancia) queda en `../01_auxiliares/exposicion_centros_acopio.xlsx`. Volver a correrlo después del 04.
- **08** propone coordenadas por el cruce de las calles de la dirección para los centros que no coinciden.
- 01–03 (extracción de enlaces del PDF y cruces de calles en OSM) se usaron para las primeras correcciones.
