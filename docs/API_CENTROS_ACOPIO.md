# Convención de datos: API de centros de acopio

Describe cómo llega la información del aplicativo «Juntos ante el Fenómeno de El Niño» y qué debe respetar el mapa.
Está dirigida a quien desarrolla el mapa y a su agente de IA.

- **Verificada con:** una respuesta completa del 23/12/2026 (453 filas, 53 centros).
- **Estado:** la consulta automática está en `.github/workflows/publicar.yml`. Empieza a funcionar cuando ese archivo llega a `main`; hasta entonces los datos se cargan a mano con el script 18.

## 1. Recorrido de los datos

```
API (POST) -> JSON temporal -> scripts/18_stock_centros.py -> data/stock_centros.csv  -> mapa
                                                           -> data/bienes_centros.csv
```

- **El mapa nunca llama a la API.** Solo lee los dos CSV.
- La consulta se hace en GitHub Actions todos los días a las 19:35 (Ecuador continental), y también con cada cambio en `main`, antes de publicar.
- El JSON original no se guarda en el repositorio ni se publica.

## 2. Solicitud

| Elemento | Valor |
|---|---|
| Método | `POST` con cuerpo JSON |
| Cuerpo | `{"api_key": "<secreto>"}` |
| Dirección | Secreto `API_URL` de GitHub Actions |
| Clave | Secreto `API_KEY` de GitHub Actions |

El repositorio es público: **la dirección y la clave no se escriben en ningún archivo**, tampoco en ejemplos o comentarios.

## 3. Respuesta

Es una lista JSON, sin envoltura (`data`, `status`, etc.). **Cada fila es un centro y un código de bien**, por lo que los
datos del centro se repiten en todas sus filas. La combinación `centro_id` + `grupo` no se repite.

Ejemplo con cantidades y responsable ficticios:

```json
[
  {
    "centro_id": 1,
    "centro_codigo": "PD26-001",
    "nombre": "Azuay - Cuenca",
    "direccion": "Remigio Crespo y Los Ríos",
    "responsable": "Nombre Apellido",
    "provincia_id": 1,
    "provincia": "AZUAY",
    "canton_id": 101,
    "canton": "CUENCA",
    "parroquia_id": 10112,
    "parroquia": "SUCRE",
    "latitud": -2.898912,
    "longitud": -79.017118,
    "inundacion": "Sin evaluar (zona no valorada en la capa)",
    "movimiento_masa": "No · sin susceptibilidad",
    "grupo": "AGUA",
    "total_ingreso": 100,
    "total_egreso": 30,
    "total_stock": 70,
    "ingreso_directo": 80,
    "ingreso_traslado": 20,
    "egreso_territorio": 25,
    "egreso_traslado": 5
  },
  {
    "centro_id": 3,
    "centro_codigo": "PD26-003",
    "nombre": "Distrito Tipo A Gualaceo - Paute",
    "direccion": "Calle Luntur y Av. Interoceánica",
    "responsable": "Nombre Apellido",
    "provincia_id": 1,
    "provincia": "AZUAY",
    "canton_id": 105,
    "canton": "PAUTE",
    "parroquia_id": 10550,
    "parroquia": "PAUTE",
    "latitud": -2.776732,
    "longitud": -78.758891,
    "inundacion": "Sí · susceptibilidad alta",
    "movimiento_masa": "Sí · susceptibilidad media",
    "grupo": null,
    "total_ingreso": 0,
    "total_egreso": 0,
    "total_stock": 0,
    "ingreso_directo": 0,
    "ingreso_traslado": 0,
    "egreso_territorio": 0,
    "egreso_traslado": 0
  }
]
```

### Campos

«Usado» indica si el script 18 lo lee hoy.

| Campo | Tipo | Usado | Significado |
|---|---|---|---|
| `centro_id` | entero | Sí | Número oficial del centro, de 1 a 53. Es `n` en los datos del mapa |
| `centro_codigo` | texto | Sí | `PD26-` y el número con tres cifras: `PD26-001` |
| `nombre`, `direccion` | texto | No | El mapa usa los de `centros_acopio.geojson` |
| `responsable` | texto | No | Dato personal. El mapa usa `responsables.csv` |
| `provincia_id` | entero | Sí | Código DPA **sin el cero inicial**: `1` es `01` |
| `canton_id` | entero | Sí | Código DPA sin el cero inicial: `101` es `0101` |
| `parroquia_id` | entero | Sí | Código DPA sin el cero inicial: `10112` es `010112` |
| `provincia`, `canton`, `parroquia` | texto | No | Nombres DPA en mayúsculas |
| `latitud`, `longitud` | decimal | No | El mapa usa las coordenadas validadas de `centros_acopio.geojson` |
| `inundacion`, `movimiento_masa` | texto | No | El mapa usa `exp_inund` y `exp_movma`, con otros textos |
| `grupo` | texto o `null` | Sí | Código del bien (sección 4) |
| `total_ingreso` | entero | Sí | Todo lo que entró |
| `total_egreso` | entero | Sí | Todo lo que salió |
| `total_stock` | entero | Sí | Lo que queda en el centro |
| `ingreso_directo` | entero | Solo validación | Entró directamente al centro |
| `ingreso_traslado` | entero | Solo validación | Entró desde otro centro |
| `egreso_territorio` | entero | Solo validación | Salió hacia el territorio |
| `egreso_traslado` | entero | Solo validación | Salió hacia otro centro |

### Reglas que siempre deben cumplirse

```
total_ingreso - total_egreso            = total_stock
ingreso_directo + ingreso_traslado      = total_ingreso
egreso_territorio + egreso_traslado     = total_egreso
centro_codigo                           = "PD26-" + centro_id con tres cifras
códigos de provincia, cantón, parroquia = los de centros_acopio.geojson
```

Si una sola fila no cumple, el script 18 se detiene y no genera archivos. Es intencional: **no se deben quitar las validaciones
para que «pase»**; hay que avisar a quien administra la API.

## 4. Códigos de bienes (`grupo`)

| Caso | Qué significa | Qué hace el script 18 |
|---|---|---|
| `null` | Centro sin bienes registrados; cantidades en 0 | El centro se conserva con totales en 0 |
| `AGUA`, `KIT_ALIMENTOS`, `BOTAS`… | Código conocido | Lo traduce con `CATALOGO` |
| Termina en `_2`, `_3`… | Variante del mismo código | Quita el número y suma las variantes |
| `P_ALIMENTACION_…` fuera del catálogo | Alimento no identificado | «Otros alimentos» |
| `J26-…` | Código sin nombre de bien | **Queda fuera de todos los totales** |
| Cualquier otro código nuevo | No está en el catálogo | «Otros bienes» |

- Los códigos llegan **cortados a unos 20 caracteres**. `P_ALIMENTACION_LE` podría ser leche o lenteja: no se debe adivinar.
- Un mismo bien puede tener dos códigos: `KIT_ALIMENTOS` y `DD_ALI_KIT_ALIMENTAC` son ambos kits de alimentos.
- Para nombrar o agrupar un bien se edita `CATALOGO` en `scripts/18_stock_centros.py`, no los CSV.

### Advertencia sobre `J26-…`

En la respuesta verificada son 171 filas y 80 códigos que suman **99.186.064**, frente a 19.484 del resto de bienes; una sola
fila llega a 20.000.000. La API no indica la unidad de medida. **No se deben sumar al stock** hasta que quien administra la API
confirme qué bien es cada código y en qué unidad está.

## 5. Archivos que lee el mapa

`data/stock_centros.csv`, una fila por centro (siempre 53):

`fecha_corte, hora_corte, n, codigo, centro, cod_prov, provincia_dpa, cod_canton, canton_dpa, cod_parroquia, parroquia_dpa, cod_poligono, ingresos, egresos, stock_total`

`data/bienes_centros.csv`, una fila por centro y bien:

`n, tipo_bien, bien, ingresos, egresos, stock_total`

- Se unen por `n`.
- Los códigos DPA son texto y **conservan el cero inicial**.
- `hora_corte` puede estar vacía.
- `tipo_bien` es uno de: Agua, Kits de alimentos, Alimentos no perecibles, Vestimenta, Enseres de cama, Aseo, Juguetes, Toldos, Otros.

**Estos dos archivos se generan: no se editan a mano.** Con la consulta automática activa, cada publicación los reemplazará.

## 6. Quién decide qué

| Tema | Responsable |
|---|---|
| Campos de la API, dirección, clave y consulta automática | Quien administra la API |
| Filtros, colores, KPI, textos y diseño | Quien desarrolla el mapa |
| Nombres y agrupación de bienes (`CATALOGO`) | Quien desarrolla el mapa |
| Cambios en las columnas de los CSV o en el uso del script 18 | Ambos, de acuerdo |

Los filtros se aplican en el script 18 o en `assets/js/app.js`. La API entrega siempre la información completa.

## 7. Situaciones previstas

| Situación | Qué hacer |
|---|---|
| La API agrega un campo | Nada: el script ignora los campos que no conoce |
| La API quita o renombra un campo usado | El script falla. Actualizar esta convención y el script a la vez |
| Aparece un código de bien nuevo | Se clasifica como «Otros». Agregarlo a `CATALOGO` cuando se confirme su nombre |
| Aparece un centro nuevo (54 o más) | El script falla. Primero hay que agregarlo a `centros_acopio.geojson` |
| Un centro no llega en la respuesta | La consulta automática se detiene. Si se usa el script 18 a mano, **no avisa: lo muestra en 0** |
| Stock negativo | El script lo informa, pero no se detiene. Consultar a quien administra la API |
| La API falla o los datos no son válidos | La actualización diaria no publica nada. Un cambio del mapa sí se publica, con los últimos datos que ya estaban en la web |

Sobre los traslados: `egreso_traslado` y `ingreso_traslado` pueden no coincidir (2.711 y 2.601 en la respuesta verificada).
Una posible causa son bienes que salieron y aún no se registran en el destino. La API no indica origen, destino ni fecha.

## 8. Pendiente de confirmar

- [ ] Significado y unidad de los códigos `J26-…`.
- [ ] Nombres completos de los códigos cortados.
- [ ] Unidad de medida de cada bien.
- [ ] Qué responde la API ante un error (clave incorrecta, servicio caído).
- [ ] Fecha de corte: la respuesta no la trae. Se usa la fecha y hora de Ecuador en que se hace la consulta.
- [x] Hora de la actualización diaria: 19:35 de Ecuador (`cron` en `publicar.yml`, en hora UTC: 00:35).
- [x] La fecha y hora del pie y de las fuentes salen de `fecha_corte` y `hora_corte` (clase `p-corte` en `index.html`). No se escriben a mano.

## 9. Probar una respuesta en local

Guarde el JSON **fuera del repositorio** y ejecute:

```
python -I scripts/18_stock_centros.py . <ruta del JSON> "AAAA-MM-DD HH:MM"
```

El comando reemplaza los dos CSV. Para descartar la prueba: `git restore data/stock_centros.csv data/bienes_centros.csv`.
