# Sistema de Monitoreo Territorial de la Respuesta Institucional – MTDH

> **Versión actual:** se muestra solo el módulo «Capacidad institucional», sin portada ni pestañas. Para volver a los 5 módulos, en `index.html` cambie la clase `un-modulo` de `<body>` por `en-inicio` y publique los datos de los demás módulos.
>
> **Cifras de `index.html` (desde el 24/12/2026):** salen del reporte «Juntos ante El Niño · Provincia» (`data/reporte_centros.csv`, `reporte_bienes.csv`, `reporte_traslados.csv` y `reporte_resumen.csv`, script 21), que incluye los traslados entre centros. Desde el corte del 25/12/2026 cuenta **kits**: en `reporte_centros.csv` los movimientos y `stock_total` son kits, y `agua_stock` (envases) y `otros_stock` (unidades) van aparte. La consulta diaria de la API sigue generando `stock_centros.csv` y `bienes_centros.csv`, pero el mapa los usa solo si no existen los archivos `reporte_*`. Cuando la API entregue estos mismos datos, basta con generar esos cuatro archivos con las mismas columnas, o borrarlos para volver a la API.
>
> **Ramas:** `main` es producción (solo centros de acopio) y es la única que se publica en GitHub Pages. `test` es de trabajo y no se publica: portada y 5 módulos; se genera con `scripts/20_revision.py`.

Plan de Actuación: Juntos ante el Fenómeno de El Niño. Mapa web (Leaflet, estático), demo para GitHub Pages
antes de pasar al servidor institucional con usuario y contraseña.

Elaboración: DGID – SGDE – MTDH. Bases al 23 de diciembre de 2026.

## Módulos

La página abre en una portada con los cinco módulos.

| Módulo (`#` en la dirección) | Qué muestra | Datos |
|---|---|---|
| Capacidad institucional (`#cap`) | Los 53 centros de acopio numerados, con esferas moradas donde hay bienes en stock, coropleta del stock total por provincia (cantón o parroquia al filtrar; en `index.html`, apagada al inicio, en tonos tomate y con tres cortes naturales de Jenks; ahí los datos generales van en una franja superior y el mapa abre en el Ecuador continental) e ingresos, egresos y stock por grupo de bienes; bodegas y direcciones provinciales, que entran en los totales, listados y descargas solo si se marcan en «Capas»; a la derecha, horario, responsable, exposición y alerta INAMHI del punto | `centros_acopio.geojson`, `stock_centros.csv`, `puntos_entrega.geojson`, `responsables.csv` |
| Asistencia humanitaria entregada (`#dem`) | Coropleta de personas damnificadas y afectadas por provincia, juntas o por separado (SitRep SNGR), y esferas proporcionales con los kits entregados (provincia, cantón, parroquia); mes, origen, tipo y comparación con las familias damnificadas | `demanda_sitrep.csv`, `entregas_efectivas.csv` |
| Disponibilidad de bienes (`#bie`) | Stock comprometido (provincia, cantón, parroquia), SENAE y stock disponible | `stock_comprometido.csv`, `articulos_senae*.csv`, `rutas_fedex.csv`, `stock_disponible.csv` |
| Movilización y distribución (`#mov`) | Despachos FedEx programados con su cronograma y rutas con flechas | `rutas_fedex.csv` |
| Brechas y alertas estratégicas (`#bre`) | Alertas (menos de 100 kits / más de 1.500) y cobertura potencial = disponibles ÷ requeridos (mínimo fijo o 1 kit por familia damnificada) | `stock_disponible.csv`, `demanda_sitrep.csv`, `parametros.csv` |

**Cambiar los umbrales:** editar los números de `data/parametros.csv` (`minimo_kits` y `redistribucion_kits`); el mapa, la leyenda y las notas se actualizan solos.

> **Nombres de responsables:** están solo en `data/responsables.csv`. Si ese archivo no se sube, el mapa funciona igual y
> no muestra nombres. Nunca se publican teléfonos, cédulas ni correos, ni los Excel de origen.

## Funciones

- Filtros por **provincia, cantón y parroquia** (DPA 2026 – MDG), desde el panel o con clic en el mapa, y buscador. SENAE, despachos, stock disponible y brechas se filtran por provincia; en asistencia humanitaria, el SitRep llega a provincia y las entregas a parroquia.
- Centros de acopio **numerados (1 a 53)**: si se taparían, el mapa los separa y una línea los une a su ubicación. Al hacer clic se abre su ficha (ubicación, «Cómo llegar» y, al desplegar, ingresos − egresos = stock) y el centro queda con un aro turquesa.
- **Traslados entre centros** (`index.html`): flechas del centro de origen al de destino, rosadas en camino, tomates si llegaron en parte y doradas si ya se recibieron; al pasar el cursor y en la columna derecha consta cuánto se envió, cuánto llegó y cuánto falta; se apagan en «Capas». Con un centro elegido se ven solo los suyos. `CAPACIDAD_INSTITUCIONAL`, `BIENES_CENTROS_ACOPIO`, `BIENES_DETALLE`, `DEMANDA_SITREP`, `STOCK_COMPROMETIDO`, `ENTREGAS_EFECTIVAS`, `DESPACHOS`, `BRECHAS` (incluye el stock disponible) y `SENAE`.
- **Ruta óptima** entre dos lugares (se abre en Google Maps, sin clave) y botón **Mi ubicación** (necesita `https` o `localhost`).
- **Exposición a amenazas** de cada centro (inundaciones y movimientos en masa, hasta 200 m, categoría más alta) en la ficha y en el Excel.
- **Descarga del mapa** en PNG e impresión, con indicadores, leyenda y fuentes.
- **Mapas base:** OpenStreetMap, Oscuro y Satélite. Google Maps exige clave de API con facturación.
- **Capas de amenaza** (apagadas al inicio): alerta meteorológica del INAMHI, susceptibilidad a inundaciones y a movimientos en masa.
- La validación de las coordenadas es **de uso interno**: no aparece en el mapa ni en los datos publicados.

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
| `data/stock_centros.csv`, `data/bienes_centros.csv` | Ingresos, egresos y stock de cada centro de acopio, con sus códigos DPA, y detalle por grupo de bienes (script 18) |
| `data/demanda_sitrep.csv`, `data/stock_comprometido.csv`, `data/stock_disponible.csv`, `data/entregas_efectivas.csv`, `data/responsables.csv` | Datos de los módulos (script 17) |
| `data/ingresos.csv`, `data/egresos.csv`, `data/planificacion*.csv`, `data/stock_kits.csv` | Versión anterior: el mapa ya no los usa |
| `data/catalogo_articulos.csv` | Categorías, artículos, presentaciones y unidades |
| `data/transporte.csv` | (Retirado de la versión actual: `VER_TRANSPORTE` en `app.js`.) Camionetas y camiones disponibles, operativos y no operativos por dirección provincial o distrital (script 13) |
| `data/puntos_entrega.geojson`, `data/rutas_fedex.csv`, `data/articulos_senae.csv`, `data/articulos_senae_detalle.csv` | Puntos de entrega y/o partida (direcciones provinciales y bodegas), rutas FedEx y Artículos SENAE por provincia, tipo de registro y transporte (script 16; sin contactos). Las bodegas que no vienen en la matriz de movilización se agregan con el script 22 (23 bodegas al 28/12/2026; 16 están en el mismo lugar que la dirección provincial y constan con los dos tipos). El detalle, con el artículo o concepto, es la base completa de la Consulta y va en la hoja SENAE de la descarga en Excel |
| `descargas/` | Bodegas del MTDH en Excel y en shapefile (ZIP), para descarga directa |
| `data/advertencia_inamhi.geojson` | Alerta del INAMHI. Para actualizarla, ejecutar `scripts/19_alerta_inamhi.py` con el archivo `meteo_warnings_no_XX.geojson` y cambiar el número y las fechas en las fuentes de `index.html`; la leyenda se actualiza sola |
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
python -I scripts/17_modulos.py . <carpeta de bases del día> <inundaciones.shp> <movma_2011.shp> "<ORGANIZACION_TERRITORIAL_PARROQUIAL.shp>"   # datos de los módulos y matriz unificada (entorno geo; siempre después del 16)
python -I scripts/18_stock_centros.py . <Base_centros_acopio.json> "AAAA-MM-DD HH:MM"   # bienes por centro de acopio y fecha de corte
python -I scripts/21_reporte_juntos.py . <MTDH_datos_riesgos_….xlsx>   # stock y traslados del reporte por provincia (toma la fecha de corte del archivo)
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
- **16** lee «Puntos focales y ubicaciones» y «Rutas» de la matriz de movilización y la «Base de entrega» del registro de bienes. Las coordenadas de los enlaces de Google Maps están en el diccionario `COORD` (Santa Elena usa la de su centro de acopio, igual al enlace). No publica nombres ni teléfonos.
- **17** arma los datos de los módulos y valida los totales con cada fuente; lee el PDF del SitRep con `lector_pdf.py`. La matriz unificada de puntos queda en `../01_auxiliares/Matriz_capacidad_institucional.xlsx`. Si PROJ falla, definir `PROJ_DATA` con la carpeta `Library\share\proj` del entorno geo. Al cambiar de bases, actualizar las fechas de corte en `index.html`.
- **15** calcula la exposición con las capas originales; el detalle (categoría en el punto, a 200 m y distancia) queda en `../01_auxiliares/exposicion_centros_acopio.xlsx`. Volver a correrlo después del 04.
- **08** propone coordenadas por el cruce de las calles de la dirección para los centros que no coinciden.
- 01–03 (extracción de enlaces del PDF y cruces de calles en OSM) se usaron para las primeras correcciones.
