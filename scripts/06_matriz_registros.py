"""Genera la matriz para solicitar a las provincias el llenado de los registros de los centros de acopio.

Hojas: INSTRUCCIONES · CENTROS (catálogo, no editar) · ENCARGADOS (ENOS y Campaña, por centro) ·
INGRESOS · EGRESOS (un registro por movimiento, con N.º de acta) · LOGISTICA (por provincia y cantón) ·
LISTAS (oculta, opciones de las listas desplegables).

Uso (entorno conda geo): python -I 06_matriz_registros.py <carpeta CENTROS_ACOPIO>
Salida: docs/Matriz_registro_centros_acopio.xlsx
"""
import csv
import json
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

MORADO, AZUL, VERDE, NARANJA, GRIS = "8C79B8", "454193", "2E7D32", "B45309", "6B7280"
LADO = Side(style="thin", color="B9A9DA")
BORDE = Border(left=LADO, right=LADO, top=LADO, bottom=LADO)
FILAS = 1000  # filas preparadas en INGRESOS y EGRESOS

TIPOS = ["ENOS", "Campaña"]  # frente de atención
UNIDADES = ["Unidades", "Fundas", "Latas", "Botellas", "Paquetes", "Frascos", "Juegos", "Cajas", "Kits"]
ORIGENES = ["Ciudadanía", "Empresa privada", "Institución pública", "Organización social", "Cooperación", "Otros"]


def titulo(ws, texto, sub, ncol):
    ws["A1"] = texto
    ws["A1"].font = Font(name="Arial", size=14, bold=True, color=AZUL)
    ws["A2"] = sub
    ws["A2"].font = Font(name="Arial", size=9, italic=True, color="595959")
    ws.sheet_view.showGridLines = False


def encabezado(ws, grupos, fila=4):
    """grupos: [(título de grupo, color, [(encabezado, ancho, editable?), ...]), ...]"""
    c = 1
    for tit, color, cols in grupos:
        ws.merge_cells(start_row=fila, start_column=c, end_row=fila, end_column=c + len(cols) - 1)
        ws.cell(fila, c, tit)
        for k, (h, w, _) in enumerate(cols):
            for r in (fila, fila + 1):
                cell = ws.cell(r, c + k)
                cell.fill = PatternFill("solid", fgColor=color)
                cell.font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
                cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
                cell.border = BORDE
            ws.cell(fila + 1, c + k, h)
            ws.column_dimensions[get_column_letter(c + k)].width = w
        c += len(cols)
    ws.row_dimensions[fila + 1].height = 46
    return [col for _, _, cols in grupos for col in cols]


def cuerpo(ws, cols, desde, hasta):
    gris = PatternFill("solid", fgColor="F3F4F6")
    for r in range(desde, hasta + 1):
        for j, (_, _, editable) in enumerate(cols, 1):
            cell = ws.cell(r, j)
            cell.border = BORDE
            cell.font = Font(name="Arial", size=10)
            cell.alignment = Alignment(vertical="center", wrap_text=True)
            if not editable:
                cell.fill = gris


def lista(ws, rango, fuente, msg):
    dv = DataValidation(type="list", formula1=fuente, allow_blank=True, showErrorMessage=True,
                        errorTitle="Valor no válido", error=msg)
    ws.add_data_validation(dv)
    dv.add(rango)


def main(base):
    base = Path(base)
    gj = json.loads((base / "data/centros_acopio.geojson").read_text(encoding="utf-8"))
    centros = sorted((f["properties"] for f in gj["features"]), key=lambda p: p["n"])
    can = list(csv.DictReader(open(base / "data/logistica_canton.csv", encoding="utf-8-sig")))
    catalogo = list(csv.DictReader(open(base / "data/catalogo_articulos.csv", encoding="utf-8-sig")))
    CATEGORIAS = list(dict.fromkeys(r["categoria"] for r in catalogo))
    wb = Workbook()

    # ---------------- INSTRUCCIONES ----------------
    ws = wb.active
    ws.title = "INSTRUCCIONES"
    titulo(ws, "Registro de centros de acopio – Fenómeno El Niño", "Ministerio de Trabajo y Desarrollo Humano · DGID – SGDE", 1)
    texto = [
        ("Qué se solicita", ""),
        ("1. ENCARGADOS", "Para cada centro de acopio de su provincia: encargado del centro para ENOS (Fenómeno El Niño) y encargado para la Campaña. Una fila por centro (ya están listadas)."),
        ("2. INGRESOS", "Una fila por cada ingreso de bienes al centro, con su N.º de acta de ingreso. Si un acta tiene varios bienes, registre una fila por bien con el mismo N.º de acta."),
        ("3. EGRESOS", "Una fila por cada salida de bienes del centro, con su N.º de acta de entrega/egreso, el destino y los beneficiarios."),
        ("4. LOGISTICA", "Por cantón: número de camionetas y camiones operativos disponibles para los centros de acopio, con la fecha de corte."),
        ("Cómo llenar", ""),
        ("N.º de centro", "Elija el número de la lista desplegable (vea la hoja CENTROS). Provincia, cantón y ciudad se completan solos."),
        ("Celdas grises", "Se calculan solas: no las escriba."),
        ("Frente", "ENOS (Fenómeno El Niño) o Campaña, según a qué frente corresponde el bien."),
        ("Categoría y artículo", "Elija la categoría (Agua, Alimentos no perecibles, Enseres del hogar, Artículos de aseo, Pañales u Otros) y luego el artículo: la lista de artículos cambia según la categoría (vea la hoja CATALOGO). Si el artículo no consta, elija «Otros (especificar)» y descríbalo en Observación."),
        ("Presentación", "Tamaño, peso, volumen o talla (p. ej. 1 kg, lata 170 g, talla M). Registre una fila por artículo y presentación."),
        ("Fechas", "Formato dd/mm/aaaa."),
        ("Cantidad", "Solo números: unidades de esa presentación (fundas, latas, paquetes…); la unidad va en su propia columna. No cuente aparte los artículos que vienen dentro de un kit."),
        ("Actas", "El N.º de acta debe coincidir con el acta física o digital firmada. Guarde las actas como respaldo."),
        ("No modifique", "Los nombres de las hojas ni el orden de las columnas: la matriz se carga automáticamente al geoportal."),
        ("Datos personales", "Nombres, teléfonos y correos de los encargados son para uso interno del MTDH y no se publican en el mapa."),
    ]
    for i, (a, b) in enumerate(texto, 4):
        ws.cell(i, 1, a).font = Font(name="Arial", size=10, bold=True, color=AZUL if not b else "1F2330")
        ws.cell(i, 2, b).font = Font(name="Arial", size=10)
        ws.cell(i, 2).alignment = Alignment(wrap_text=True, vertical="top")
        if not b:
            ws.cell(i, 1).font = Font(name="Arial", size=11, bold=True, color=AZUL)
    ws.column_dimensions["A"].width = 20
    ws.column_dimensions["B"].width = 110

    # ---------------- LISTAS (oculta) ----------------
    wl = wb.create_sheet("LISTAS")
    for j, (h, vals) in enumerate([("Frente", TIPOS), ("Categoría", CATEGORIAS), ("Unidad", UNIDADES), ("Origen", ORIGENES)], 1):
        wl.cell(1, j, h)
        for i, v in enumerate(vals, 2):
            wl.cell(i, j, v)
    # artículos de cada categoría en columnas F, G…; la lista de artículos depende de la categoría elegida
    ult_art = max(sum(1 for r in catalogo if r["categoria"] == c) for c in CATEGORIAS) + 1
    for k, cat in enumerate(CATEGORIAS):
        col = 6 + k
        wl.cell(1, col, cat)
        for i, a in enumerate((r["articulo"] for r in catalogo if r["categoria"] == cat), 2):
            wl.cell(i, col, a)
    wl.sheet_state = "hidden"
    f_tipo = f"LISTAS!$A$2:$A${len(TIPOS) + 1}"
    f_cat = f"LISTAS!$B$2:$B${len(CATEGORIAS) + 1}"
    f_uni = f"LISTAS!$C$2:$C${len(UNIDADES) + 1}"
    f_ori = f"LISTAS!$D$2:$D${len(ORIGENES) + 1}"
    col_ini, col_fin = get_column_letter(6), get_column_letter(5 + len(CATEGORIAS))

    def f_art(celda_cat):  # columna de LISTAS que corresponde a la categoría, recortada a sus artículos
        c = f"MATCH({celda_cat},LISTAS!${col_ini}$1:${col_fin}$1,0)"
        return f"OFFSET(LISTAS!${col_ini}$2,0,{c}-1,COUNTA(OFFSET(LISTAS!${col_ini}$2:${col_ini}${ult_art},0,{c}-1)),1)"

    # ---------------- CATALOGO (visible, referencia) ----------------
    wk = wb.create_sheet("CATALOGO")
    titulo(wk, "Catálogo de categorías y artículos", "Categorías de donación de la campaña «Juntos ante el Fenómeno de El Niño».", 4)
    cols = encabezado(wk, [("Catálogo", AZUL, [("Categoría", 24, False), ("Artículo", 28, False), ("Presentaciones sugeridas", 50, False), ("Unidad sugerida", 14, False)])])
    for i, r in enumerate(catalogo, 6):
        for j, v in enumerate([r["categoria"], r["articulo"], r["presentaciones"].replace("|", " · "), r["unidad"]], 1):
            wk.cell(i, j, v)
    cuerpo(wk, cols, 6, 5 + len(catalogo))
    wk.freeze_panes = "A6"
    wk.auto_filter.ref = f"A5:D{5 + len(catalogo)}"

    # ---------------- CENTROS (catálogo) ----------------
    wc = wb.create_sheet("CENTROS")
    titulo(wc, "Catálogo de centros de acopio (no editar)", "Fuente: Puntos de Donación 2026 (MTDH) y DPA 2026 (MDG).", 9)
    cols = encabezado(wc, [("Centro de acopio", MORADO, [("N.º centro", 9, False), ("Provincia", 18, False), ("Cantón", 20, False),
                                                          ("Parroquia", 22, False), ("Ciudad", 18, False), ("Dirección", 50, False),
                                                          ("Días de atención", 26, False), ("Horario", 14, False)])])
    for i, p in enumerate(centros, 6):
        for j, v in enumerate([p["n"], p["provincia_dpa"], p["canton_dpa"], p["parroquia_dpa"], p["ciudad"],
                               p["direccion"], p["dias_atencion"], p["horario"]], 1):
            wc.cell(i, j, v)
    cuerpo(wc, cols, 6, 5 + len(centros))
    wc.freeze_panes = "B6"
    wc.auto_filter.ref = f"A5:H{5 + len(centros)}"
    ult_c = 5 + len(centros)
    rango_c = f"CENTROS!$A$6:$H${ult_c}"
    f_n = f"CENTROS!$A$6:$A${ult_c}"

    def busca(celda, col):
        return f'=IF({celda}="","",IFERROR(VLOOKUP({celda},{rango_c},{col},FALSE),"N.º no válido"))'

    # ---------------- ENCARGADOS ----------------
    we = wb.create_sheet("ENCARGADOS")
    titulo(we, "Encargados de los centros de acopio", "Uso interno del MTDH: no se publica en el mapa.", 13)
    persona = lambda: [("Nombres y apellidos", 28, True), ("Cargo", 20, True), ("Teléfono", 14, True), ("Correo institucional", 28, True)]
    cols = encabezado(we, [("Centro de acopio", MORADO, [("N.º centro", 9, False), ("Provincia", 16, False), ("Cantón", 18, False),
                                                          ("Ciudad", 16, False), ("Dirección", 40, False)]),
                           ("Encargado – ENOS (Fenómeno El Niño)", AZUL, persona()),
                           ("Encargado – Campaña", VERDE, persona()),
                           ("", GRIS, [("Observación", 30, True)])])
    for i, p in enumerate(centros, 6):
        for j, v in enumerate([p["n"], p["provincia_dpa"], p["canton_dpa"], p["ciudad"], p["direccion"]], 1):
            we.cell(i, j, v)
    cuerpo(we, cols, 6, 5 + len(centros))
    we.freeze_panes = "F6"
    we.auto_filter.ref = f"A5:{get_column_letter(len(cols))}{5 + len(centros)}"

    # ---------------- INGRESOS / EGRESOS ----------------
    def registro(nombre, tit, extra, acta, quien, fecha):
        w = wb.create_sheet(nombre)
        titulo(w, tit, "Una fila por artículo, presentación y acta. Celdas grises: se completan solas.", 16)
        cols = encabezado(w, [
            ("Registro", MORADO, [("N.º registro", 9, False), (fecha, 13, True), ("N.º centro", 9, True)]),
            ("Centro de acopio (automático)", GRIS, [("Provincia", 16, False), ("Cantón", 18, False), ("Ciudad", 16, False)]),
            ("Bienes", AZUL, [("Frente (ENOS / Campaña)", 12, True), ("Categoría", 22, True), ("Artículo", 26, True),
                              ("Presentación o talla", 16, True), ("Cantidad", 10, True), ("Unidad", 12, True)]),
            ("Respaldo", VERDE, extra + [(acta, 16, True), (quien, 26, True), ("Observación", 30, True)]),
        ])
        ini, fin = 6, 5 + FILAS
        for r in range(ini, fin + 1):
            w.cell(r, 1, f'=IF(AND(B{r}="",C{r}=""),"",ROW()-5)')
            w.cell(r, 4, busca(f"C{r}", 2))
            w.cell(r, 5, busca(f"C{r}", 3))
            w.cell(r, 6, busca(f"C{r}", 5))
            w.cell(r, 2).number_format = "dd/mm/yyyy"
            w.cell(r, 11).number_format = "#,##0.##"
        cuerpo(w, cols, ini, fin)
        lista(w, f"C{ini}:C{fin}", f_n, "Elija un N.º de centro de la hoja CENTROS.")
        lista(w, f"G{ini}:G{fin}", f_tipo, "Elija ENOS o Campaña.")
        lista(w, f"H{ini}:H{fin}", f_cat, "Elija una categoría de la lista.")
        lista(w, f"I{ini}:I{fin}", f_art(f"H{ini}"), "Elija primero la categoría y luego un artículo de su lista (vea la hoja CATALOGO).")
        lista(w, f"L{ini}:L{fin}", f_uni, "Elija una unidad de la lista.")
        if nombre == "INGRESOS":
            lista(w, f"M{ini}:M{fin}", f_ori, "Elija el origen de la lista.")
        dv = DataValidation(type="date", operator="between", formula1="DATE(2026,1,1)", formula2="DATE(2027,12,31)",
                            showErrorMessage=True, errorTitle="Fecha no válida", error="Escriba una fecha (dd/mm/aaaa).")
        w.add_data_validation(dv)
        dv.add(f"B{ini}:B{fin}")
        dv = DataValidation(type="decimal", operator="greaterThanOrEqual", formula1="0", showErrorMessage=True,
                            errorTitle="Cantidad no válida", error="Escriba solo un número mayor o igual a 0.")
        w.add_data_validation(dv)
        dv.add(f"K{ini}:K{fin}")
        w.freeze_panes = "D6"
        w.auto_filter.ref = f"A5:{get_column_letter(len(cols))}{fin}"

    registro("INGRESOS", "Registro de INGRESOS a los centros de acopio", [("Origen de la donación", 20, True)],
             "N.º de acta de ingreso", "Encargado que recibe", "Fecha de ingreso")
    registro("EGRESOS", "Registro de EGRESOS de los centros de acopio",
             [("Destino (lugar, albergue o comunidad)", 28, True), ("Beneficiarios (n.º de familias)", 14, True)],
             "N.º de acta de entrega / egreso", "Encargado que entrega", "Fecha de egreso")

    # ---------------- LOGÍSTICA ----------------
    wg = wb.create_sheet("LOGISTICA")
    titulo(wg, "Logística operativa por provincia y cantón", "Vehículos operativos disponibles para los centros de acopio.", 8)
    cols = encabezado(wg, [("DPA 2026 – MDG", AZUL, [("Cód. provincia", 9, False), ("Provincia", 18, False), ("Cód. cantón", 9, False), ("Cantón", 22, False)]),
                           ("Vehículos operativos", VERDE, [("Camionetas operativas", 13, True), ("Camiones operativos", 13, True),
                                                            ("Fecha de corte", 13, True), ("Observación", 34, True)])])
    for i, r in enumerate(can, 6):
        for j, v in enumerate([r["cod_prov"], r["provincia"], r["cod_canton"], r["canton"]], 1):
            wg.cell(i, j, v)
        wg.cell(i, 7).number_format = "dd/mm/yyyy"
    fin = 5 + len(can)
    cuerpo(wg, cols, 6, fin)
    dv = DataValidation(type="whole", operator="greaterThanOrEqual", formula1="0", showErrorMessage=True,
                        errorTitle="Valor no válido", error="Escriba un número entero mayor o igual a 0.")
    wg.add_data_validation(dv)
    dv.add(f"E6:F{fin}")
    wg.freeze_panes = "E6"
    wg.auto_filter.ref = f"A5:H{fin}"

    wb.move_sheet("LISTAS", offset=10)
    salida = base / "docs/Matriz_registro_centros_acopio.xlsx"
    wb.save(salida)
    print("->", salida)


if __name__ == "__main__":
    main(sys.argv[1])
