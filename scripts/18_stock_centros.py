# Bienes de los centros de acopio: base del aplicativo en JSON (una fila por centro y código de bien)
# -> data/stock_centros.csv (totales por centro) y data/bienes_centros.csv (detalle por grupo y bien)
# Uso: python -I scripts/18_stock_centros.py . <Base_centros_acopio.json> "2026-12-22 14:00"
# stock = ingresos - egresos. Los códigos «J26-…» no tienen nombre de bien: quedan fuera hasta tener el catálogo.
import csv, json, pathlib, re, sys
from collections import OrderedDict

ORDEN = ['Agua', 'Kits de alimentos', 'Alimentos no perecibles', 'Vestimenta', 'Enseres de cama', 'Aseo', 'Juguetes', 'Toldos', 'Otros']
PENDIENTE = 'Por validar (J26)'
# código (sin el _2, _3… final) -> (tipo_bien agregado, bien). Los códigos vienen cortados: donde no hay certeza va un nombre general
CATALOGO = {
    'AGUA': ('Agua', 'Agua (envases)'), 'KIT_ALIMENTOS': ('Kits de alimentos', 'Kits de alimentos'), 'DD_ALI_KIT_ALIMENTAC': ('Kits de alimentos', 'Kits de alimentos'),
    'TOLDOS': ('Toldos', 'Toldos'), 'BOTAS': ('Vestimenta', 'Botas de caucho'), 'DD_VES_KIT_VESTIMENT': ('Vestimenta', 'Kits de vestimenta'),
    'P_VESTIMENTA_ROPA': ('Vestimenta', 'Ropa'), 'P_VESTIMENTA_ZAPA': ('Vestimenta', 'Calzado'), 'P_VESTIMENTA_MEDI': ('Vestimenta', 'Medias'),
    'DD_CAM_COBIJAS': ('Enseres de cama', 'Cobijas'), 'P_HOGAR_SABANAS': ('Enseres de cama', 'Sábanas'), 'DD_CAM_EDREDON': ('Enseres de cama', 'Edredones'), 'DD_CAM_SABANAS': ('Enseres de cama', 'Sábanas'), 'DD_JUGUETES': ('Juguetes', 'Juguetes'),
    'KIT_ASEO': ('Aseo', 'Kits de aseo'), 'DD_ASE_KIT_ASEO': ('Aseo', 'Kits de aseo'), 'DD_ASE_ALCOHOL': ('Aseo', 'Alcohol'), 'DD_ASE_DESINFECTANTE': ('Aseo', 'Desinfectante'),
    'DD_ASE_JABON': ('Aseo', 'Jabón'), 'P_ASEO_JABON_DE_B': ('Aseo', 'Jabón'), 'P_ASEO_JABON_DE_R': ('Aseo', 'Jabón'), 'DD_ASE_PANALES': ('Aseo', 'Pañales'),
    'DD_ASE_PAPEL_HIGIENI': ('Aseo', 'Papel higiénico'), 'DD_ASE_TOALLAS': ('Aseo', 'Toallas'), 'P_ASEO_CEPILLOS_D': ('Aseo', 'Cepillos de dientes'),
    'P_ASEO_PANITOS_HU': ('Aseo', 'Pañitos húmedos'), 'P_ASEO_DEL_HOGAR_': ('Aseo', 'Aseo del hogar'), 'P_ASEO_PASTA_DENT': ('Aseo', 'Pasta dental'),
    'P_ALIMENTACION_AC': ('Alimentos no perecibles', 'Aceite'), 'P_ALIMENTACION_AT': ('Alimentos no perecibles', 'Atún'), 'P_ALIMENTACION_AV': ('Alimentos no perecibles', 'Avena'),
    'P_ALIMENTACION_AZ': ('Alimentos no perecibles', 'Azúcar'), 'P_ALIMENTACION_FI': ('Alimentos no perecibles', 'Fideos'),
    'REPELENTE': ('Otros', 'Repelente'), 'DD_MAS_COMIDA': ('Otros', 'Comida para mascotas'), 'DD_COC_PLATOS': ('Otros', 'Platos'), 'DD_OTROS': ('Otros', 'Otros bienes'),
}
NOM = {7: 'Riobamba (Dirección Provincial)', 9: 'Ambato (Mariano Castillo)', 10: 'Ambato (Pareja Diezcanseco)', 36: 'Quito Sur', 37: 'Quito Norte'}

def clasificar(codigo):
    if not codigo: return None
    if codigo.startswith('J26-'): return PENDIENTE, codigo
    k = re.sub(r'_\d+$', '', codigo)
    if k in CATALOGO: return CATALOGO[k]
    return ('Alimentos no perecibles', 'Otros alimentos') if k.startswith('P_ALIMENTACION') else ('Otros', 'Otros bienes')

def main():
    raiz, base, corte = pathlib.Path(sys.argv[1]), sys.argv[2], (sys.argv[3].split() + [''])[:2] # la hora puede faltar
    filas = json.loads(pathlib.Path(base).read_text(encoding='utf-8-sig'))
    centros = {f['properties']['n']: f['properties'] for f in json.loads((raiz / 'data/centros_acopio.geojson').read_text(encoding='utf-8-sig'))['features']}
    tot, det = OrderedDict((n, [0, 0, 0]) for n in sorted(centros)), {}
    for f in filas:
        n = f['centro_id']; c = centros[n]
        assert f['centro_codigo'] == f'PD26-{n:03d}', f
        # códigos DPA: la base los trae sin el cero inicial; deben ser los mismos de la matriz validada
        assert (f"{f['provincia_id']:02d}", f"{f['canton_id']:04d}", f"{f['parroquia_id']:06d}") == (c['cod_prov'], c['cod_canton'], c['cod_parroquia']), f
        v = [f['total_ingreso'], f['total_egreso'], f['total_stock']]
        assert v[0] - v[1] == v[2] and f['ingreso_directo'] + f['ingreso_traslado'] == v[0] and f['egreso_territorio'] + f['egreso_traslado'] == v[1], f
        t = clasificar(f['grupo'])
        if not t or t[0] == PENDIENTE: continue
        for d in (tot[n], det.setdefault((n, *t), [0, 0, 0])):
            for i in range(3): d[i] += v[i]
    def guardar(nombre, L):
        with open(raiz / 'data' / nombre, 'w', encoding='utf-8', newline='') as h:
            w = csv.DictWriter(h, L[0]); w.writeheader(); w.writerows(L)
    dpa = lambda c: {k: c[k] for k in ('cod_prov', 'provincia_dpa', 'cod_canton', 'canton_dpa', 'cod_parroquia', 'parroquia_dpa', 'cod_poligono')}
    val = lambda v: dict(zip(('ingresos', 'egresos', 'stock_total'), v))
    S = [{'fecha_corte': corte[0], 'hora_corte': corte[1], 'n': n, 'codigo': f'PD26-{n:03d}', 'centro': NOM.get(n, centros[n]['ciudad']), **dpa(centros[n]), **val(v)} for n, v in tot.items()]
    B = [{'n': n, 'tipo_bien': t, 'bien': b, **val(v)} for (n, t, b), v in sorted(det.items(), key=lambda x: (x[0][0], ORDEN.index(x[0][1]), x[0][2]))]
    guardar('stock_centros.csv', S); guardar('bienes_centros.csv', B)
    s = lambda k: sum(x[k] for x in S)
    assert all(s(k) == sum(b[k] for b in B) for k in ('ingresos', 'egresos', 'stock_total'))
    print('ingresos', s('ingresos'), '- egresos', s('egresos'), '= stock', s('stock_total'), 'en', sum(x['stock_total'] > 0 for x in S), 'centros y', len({x['cod_prov'] for x in S if x['stock_total'] > 0}), 'provincias')
    for t in ORDEN: print(f'  {t}:', *(sum(b[k] for b in B if b['tipo_bien'] == t) for k in ('ingresos', 'egresos', 'stock_total')))
    print('  negativos:', [b for b in B if b['stock_total'] < 0])

if __name__ == '__main__': main()