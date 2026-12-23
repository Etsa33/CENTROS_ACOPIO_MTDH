# Instrucciones para agentes de IA

Mapa web estático (Leaflet, sin compilación) publicado en GitHub Pages desde `main`. Responda en español.
Trabajan dos personas en paralelo: una en el mapa y otra en la conexión con la API.

## Antes de tocar datos de bienes o stock

Lea `docs/API_CENTROS_ACOPIO.md`. Es la convención acordada sobre cómo llega la información.

## Reglas

1. **Repositorio público.** No escriba claves, direcciones de la API, teléfonos, cédulas ni correos en ningún archivo.
2. **El navegador no llama a la API.** `assets/js/app.js` solo lee archivos de `data/`. Si le piden «conectar la API», explique que la consulta va en GitHub Actions.
3. **No edite a mano** `data/stock_centros.csv` ni `data/bienes_centros.csv`: los genera `scripts/18_stock_centros.py`.
4. **No renombre, mueva ni borre** `.github/`, `scripts/18_stock_centros.py`, `data/centros_acopio.geojson` ni este archivo.
5. **No quite las validaciones** (`assert`) del script 18 para evitar un error. Informe qué fila falla.
6. **No sume los códigos `J26-…`** al stock ni invente nombres para códigos de bienes desconocidos.
7. Cambiar columnas de esos CSV, o los argumentos del script 18, requiere acuerdo de ambas personas y actualizar la convención en el mismo cambio.

## Se puede cambiar con libertad

Filtros, KPI, colores, textos, leyenda y diseño (`index.html`, `assets/`), y el diccionario `CATALOGO` del script 18.

## Al trabajar

- Ejecute `git pull` antes de empezar. No borre y vuelva a subir carpetas completas: se pierden los cambios de la otra persona.
- Pruebe en local con `python -m http.server 8090` y abra `http://localhost:8090`.
- Todo lo que llega a `main` se publica. Use otra rama para lo que no esté probado.
