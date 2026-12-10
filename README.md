# Centros de Acopio · Derechos con Dignidad · Fenómeno El Niño

Mapa web (Leaflet, estático) de los centros de acopio / puntos de donación del Ministerio de Trabajo y
Desarrollo Humano (MTDH). Usa la misma línea gráfica del Geoportal MTDH de gestión de riesgos y está
pensado para integrarse después como un módulo más de ese geoportal.

Elaboración: DGID – SGDE – MTDH. Corte: 10 de diciembre de 2026.

## Publicar en GitHub Pages

1. Crear el repositorio (p. ej. `CENTROS_ACOPIO`) y subir **todo el contenido de esta carpeta**.
2. *Settings → Pages → Deploy from a branch → `main` / root*.
3. El mapa queda en `https://<usuario>.github.io/CENTROS_ACOPIO/`.

Para verlo en local (el navegador no carga los datos si se abre `index.html` con doble clic):

```
python -m http.server 8000
```

y abrir `http://localhost:8000`.

## Estructura

| Ruta | Contenido |
|---|---|
| `index.html` | Página del mapa |
| `assets/css/estilos.css` | Línea gráfica del Geoportal MTDH (copia) |
| `assets/css/acopio.css` | Estilos propios de este mapa |
| `assets/js/app.js` | Lógica del mapa (filtros, indicadores, listado, descarga CSV) |
| `data/centros_acopio.geojson` | **Capa que usa el mapa** (52 centros) |
| `data/centros_acopio.csv` | La misma tabla para revisar en Excel |
| `data/logistica_provincial.csv` | Por levantar: encargado, camionetas y camiones operativos por provincia |
| `data/movimientos.csv` | Por levantar: ingresos y egresos por centro, con n.º de acta |
| `data/dpa_provincias.geojson` | Límites provinciales (DPA MDG 17.07.2026) |
| `data/intermedios/` | Enlaces extraídos del PDF y su resolución |
| `docs/fuentes/Puntos_de_Donacion_2026_VF.pdf` | Fuente oficial |
| `docs/revision_coordenadas.csv` | Centros cuya ubicación hay que confirmar |
| `scripts/` | Procesamiento reproducible (01 → 04) |

## Procesamiento

```
python -I scripts/01_extraer_enlaces_pdf.py docs/fuentes/Puntos_de_Donacion_2026_VF.pdf data/intermedios/enlaces_pdf.csv
python -I scripts/02_resolver_enlaces.py data/intermedios/enlaces_pdf.csv data/intermedios/enlaces_resueltos.csv
python -I scripts/03_buscar_intersecciones_osm.py data/intermedios/intersecciones_osm.csv
python -I scripts/04_construir_centros.py . ../GEOPORTAL_MTDH/data/dpa_parroquias.geojson   # entorno conda geo
```

1. **01** lee las anotaciones de enlace del PDF (sin librerías externas).
2. **02** sigue los enlaces cortos de Google Maps y extrae la coordenada del lugar marcado.
3. **03** busca en OpenStreetMap el cruce de calles de las direcciones cuyo enlace falla.
4. **04** arma la tabla final (los datos del PDF están transcritos en el script), aplica las correcciones,
   valida cada punto contra los cantones DPA y escribe el GeoJSON, el CSV y la lista de revisión.

Para corregir una coordenada: editar el diccionario `CORR` de `scripts/04_construir_centros.py`
(lat, lon, método, estado, observación) y volver a correr el script 04.

## Estado de la ubicación

- **Ubicado** (34): lugar marcado en el enlace del PDF o código Plus; cae en el cantón correcto.
- **Aproximado** (3): Tulcán; el enlace es una foto o Street View (posición de la cámara).
- **Por verificar** (15): enlace roto, no es de Google Maps o marca otro lugar; se ubicó el cruce de calles.
  Detalle en `docs/revision_coordenadas.csv`.

## Variables por incorporar

- Ingresos y egresos de cada centro, con su acta (`data/movimientos.csv`).
- Encargado de centros de acopio por provincia (Manabí: por confirmar) y logística operativa:
  camionetas y camiones (`data/logistica_provincial.csv`). El panel muestra «Por levantar» hasta que se llenen.
