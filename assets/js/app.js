// Sistema de Monitoreo Territorial de la Respuesta Institucional – MTDH
// Módulos: cap (capacidad institucional), dem (asistencia humanitaria entregada: damnificados, afectados y entregas efectivas), bie (disponibilidad de bienes), mov (despachos programados) y bre (brechas y alertas).
// Mapa Leaflet estático. Datos: data/centros_acopio.geojson (scripts 04 y 05, a partir de la matriz
// Puntos_de_Donacion_2026_DPA_coordenadas.xlsx), data/stock_centros.csv y data/bienes_centros.csv (ingresos, egresos y stock de los centros, script 18), data/transporte.csv, data/planificacion.csv y planificacion_items.csv
// (script 13, codificados con la DPA 2026 MDG), data/ingresos.csv y data/egresos.csv (sin registros se muestran en 0).
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('es-EC');
  const titulo = (s) => String(s ?? '').toLowerCase().replace(/(^|[\s(–-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    .replace(/ (De|Del|La|Los|Las|Y|El)\b/g, (m) => m.toLowerCase());
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // la validación de coordenadas es de uso interno (01_auxiliares/geo_centros_acopio.xlsx): no se publica
  const estado = { mod: 'cap', dem: 'impactadas', bie: 'asis', asis: 'comp', grupo: '', bre: 'alertas', req: 'min', det: '', prov: '', can: '', par: '', cen: null, txt: '', sel: null, cat: 'Alimentos no perecibles' };
  // mínimo referencial de kits por provincia y umbral de redistribución: se cambian en data/parametros.csv, sin tocar este archivo
  let MIN_KITS = 100, MAX_KITS = 1500;
  const VER_TRANSPORTE = false; // transporte retirado; para volver a mostrarlo: true, publicar data/transporte.csv y quitar la clase «sin-tr» en index.html
  let STOCK = [], BIENES = [], TRASL = [], RESUMEN = [], REP = false, // REP: cifras del reporte «Juntos ante El Niño · Provincia» (script 21) en lugar de las de la API
     PUNTOS = [], RUTAS = [], SENAE = [], SENAE_DET = [], capaPuntos, capaBase, capaExtra, capaRutas, CENTROS = [], TRANS = [], COMP = [], DISP = [], DEMANDA = [], ENTR = [], CAP = [], TERR = [], map, capa, limites, base, capaDpa;
  // vista activa: cap | dem | comp | senae | disp | desp | bre
  const SOLO = document.body.classList.contains('un-modulo'); // solo el primer módulo: sin portada ni pestañas, y sin cargar los datos de los demás
  const vista = () => (estado.mod === 'mov' ? 'desp' : estado.mod !== 'bie' ? estado.mod : estado.bie === 'juntos' ? 'disp' : estado.asis);
  const conRutas = () => ['senae', 'desp'].includes(vista()); // vistas con puntos de partida, entrega y rutas
  const soloProv = () => !['cap', 'comp', 'dem'].includes(vista()); // vistas con datos solo por provincia
  const enProv = (r) => !estado.prov || r.cod_prov === estado.prov;
  const DPA = {}; // provincias, cantones, parroquias (GeoJSON)
  const marcadores = new Map();

  // ---------------- mapa ----------------
  const BASES = {
    osm: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, crossOrigin: 'anonymous', attribution: '© colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }),
    oscuro: () => L.layerGroup(['Base', 'Reference'].map((c) =>
      L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_${c}/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 19, maxNativeZoom: 16, crossOrigin: 'anonymous', attribution: 'Mapa base © Esri, HERE, Garmin, © colaboradores de OpenStreetMap' }))),
    sat: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, crossOrigin: 'anonymous', attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics' }),
  };
  const ATRIB = { osm: '© colaboradores de OpenStreetMap',
    oscuro: '© Esri, HERE, Garmin, © colaboradores de OpenStreetMap', sat: 'imágenes © Esri, Maxar, Earthstar Geographics' };
  // sobre el satélite y el mapa oscuro los límites van en morado claro para que contrasten
  let baseK = 'osm', provLayer;
  const fondoOsc = () => baseK === 'sat' || baseK === 'oscuro';
  const LIM = () => (fondoOsc() ? '#D9D3FF' : '#454193'), LIM2 = () => (fondoOsc() ? '#ECE9FF' : '#6d68b8');
  function cambiarBase(k) {
    baseK = k; map.getContainer().classList.toggle('base-oscura', k === 'oscuro');
    if (base) map.removeLayer(base);
    base = BASES[k]().addTo(map);
    if (provLayer) { provLayer.setStyle({ color: LIM(), weight: fondoOsc() ? 2 : 1.6, opacity: fondoOsc() ? 1 : 0.9 }); pintarDpa(); pintarLeyenda(); }
  }

  function iniciarMapa() {
    map = L.map('map', { zoomControl: false, minZoom: 4, zoomSnap: SOLO ? 0.25 : 0.5 }).setView([-1.6, -83.6], 6);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    L.control.zoom({ position: 'topleft', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
    const norte = L.control({ position: 'topleft' });
    norte.onAdd = () => {
      const d = L.DomUtil.create('div', 'north');
      d.title = 'Norte';
      d.innerHTML = '<svg viewBox="0 0 22 34"><text x="11" y="10" text-anchor="middle" font-size="10" font-weight="800" fill="#454193" font-family="Montserrat">N</text><path d="M11 12 L17 32 L11 27 L5 32 Z" fill="#454193"/><path d="M11 12 L11 27 L5 32 Z" fill="#8A84D6"/></svg>';
      return d;
    };
    norte.addTo(map);
    const ubic = L.control({ position: 'topleft' });
    ubic.onAdd = () => {
      const b = L.DomUtil.create('button', 'btn-ubic');
      b.id = 'btnUbic'; b.type = 'button'; b.title = 'Mi ubicación (otro clic la quita)'; b.setAttribute('aria-label', 'Mostrar u ocultar mi ubicación');
      b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5"/><circle class="c" cx="12" cy="12" r="2.6"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg>';
      L.DomEvent.disableClickPropagation(b); b.onclick = ubicarme;
      return b;
    };
    ubic.addTo(map);
    map.createPane('ubicacion'); map.getPane('ubicacion').style.zIndex = 590;
    map.createPane('rutas'); map.getPane('rutas').style.zIndex = 445; // rutas FedEx (curvas)
    map.createPane('puntos'); map.getPane('puntos').style.zIndex = 610; // puntos de entrega y/o partida, sobre la punta de los pines (SVG: salen en la descarga)
    map.createPane('coro'); map.getPane('coro').style.zIndex = 375; map.getPane('coro').style.pointerEvents = 'none'; // coropletas, debajo de las amenazas
    map.createPane('dpa'); map.getPane('dpa').style.zIndex = 420; map.getPane('dpa').style.pointerEvents = 'none';
    map.createPane('clic'); map.getPane('clic').style.zIndex = 405; // polígonos para filtrar desde el mapa
    // capas de amenaza: debajo de los límites y sin capturar el clic (el filtro por provincia sigue activo)
    [['amenaza', 380], ['advertencia', 395], ['crecida', 410]].forEach(([n, z]) => { const p = map.createPane(n); p.style.zIndex = z; p.style.pointerEvents = 'none'; });
    cambiarBase('osm');
  }

  // ---------------- leyenda, a la derecha del mapa ----------------
  let lgBody;
  function iniciarLeyenda() {
    const d = document.createElement('div');
    d.className = 'legend centro';
    d.innerHTML = '<div class="lg-h"><span>Leyenda</span><button title="Minimizar o expandir la leyenda">–</button></div><div class="lg-b"></div>';
    lgBody = d.querySelector('.lg-b');
    if (SOLO && innerWidth < 1100) { d.classList.add('min'); d.querySelector('button').textContent = '+'; } // en pantallas medianas y celulares no tapa el país
    d.querySelector('.lg-h').onclick = () => {
      d.classList.toggle('min');
      d.querySelector('button').textContent = d.classList.contains('min') ? '+' : '–';
    };
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    document.querySelector('.escena').appendChild(d);
  }
  function pintarLeyenda() {
    const fon = fondoOsc() ? '#3a3a42' : '#fff';
    // línea discontinua como SVG: se ve igual en pantalla y en el mapa descargado
    const linea = (c, g, d) => `border:0;background:${fon} url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="19" height="12"><rect x="1" y="1" width="17" height="10" fill="none" stroke="${c}" stroke-width="${g}" stroke-dasharray="${d}"/></svg>`)}')`;
    let h = '';
    const v = vista(), esp = coroSpec();
    if (v === 'cap') {
      if ($('cCentros').checked) h += `<div class="lg-grupo"><h4>Centros de acopio</h4>${[['<span class="esf esf-s"></span>', 'Con bienes en stock'], ...(filtrados('Centro de acopio').some(recibio) ? [['<span class="esf esf-r"></span>', 'Ya recibieron traslados']] : []), ['<span class="esf esf-0"></span>', SOLO ? 'Sin bienes en stock' : 'Sin bienes registrados'], ...(estado.sel ? [['<span class="esf-sel"></span>', 'Centro seleccionado']] : [])].map((x) => `<div class="row"><span class="esf-c m">${x[0]}</span>${x[1]}</div>`).join('')}</div>`;
      const f = [[$('cBodegas').checked, '<span class="pt pt-par"></span>', 'Bodega'],
        [$('cDirecciones').checked, '<span class="pt pt-ent"></span>', 'Dirección provincial']].filter((x) => x[0]);
      if (f.length) h += `<div class="lg-grupo"><h4>Otros puntos</h4>${f.map((x) => `<div class="row">${x[1]}${x[2]}</div>`).join('')}</div>`;
    }
    if (conTras() && estTras.size) {
      const fl = (c, b) => `<svg width="30" height="14" viewBox="0 0 30 14" style="flex:none"><path d="M3 7H18" stroke="${b}" stroke-width="3.200" stroke-linecap="round"/><path d="M17 2.500L28 7L17 11.500L19.500 7Z" fill="${c}" stroke="${b}" stroke-width="1.200" stroke-linejoin="round"/><path d="M3 7H19" stroke="${c}" stroke-width="2" stroke-linecap="round"/></svg>`;
      h += `<div class="lg-grupo"><h4>Traslados entre centros</h4>${Object.entries(TRAS_EST).filter(([k]) => estTras.has(k)).map(([t, x]) => `<div class="row">${fl(...x)}${t}</div>`).join('')}</div>`;
    }
    if (conRutas()) {
      h += `<div class="lg-grupo"><h4>${v === 'senae' ? 'SENAE' : 'Despachos'}</h4>` +
        [['ent', 'Punto de entrega'], ['ambos', 'Entrega y partida'], ['par', 'Partida (bodega)']].map(([c, t]) => `<div class="row"><span class="pt pt-${c}"></span>${t}</div>`).join('');
      const ln = capaRutas ? capaRutas.getLayers() : [];
      if (ln.some((l) => !l.options.dashArray)) h += '<div class="row"><span class="ln-ruta"></span>Ruta FedEx desde la bodega</div>';
      if (ln.some((l) => l.options.dashArray)) h += '<div class="row"><span class="ln-ruta kits"></span>Retiro adicional de kits</div>';
      h += '</div>';
    }
    if (esp) h += `<div class="lg-grupo"><h4>${esc(esp.titulo)}</h4>${esp.clases.map((c) => `<div class="row"><span class="sw" style="background:${c.color}"></span>${esc(c.txt)}</div>`).join('')}</div>`;
    if (escEntr) h += `<div class="lg-grupo"><h4>Entregas efectivas (kits)</h4>${escEntr.ref.map((x) => `<div class="row"><span class="esf-c"><span class="esf" style="width:${2 * escEntr.radio(x)}px;height:${2 * escEntr.radio(x)}px"></span></span>${nf.format(x)}</div>`).join('')}</div>`;
    h += `<div class="lg-grupo"><h4>Límites</h4><div class="row"><span class="sw" style="border:2px solid ${LIM()};background:${fon}"></span>Provincia</div>`;
    if (estado.prov && !soloProv()) h += `<div class="row"><span class="sw" style="${linea(LIM(), 1.6, '4 3')}"></span>Cantón</div>`;
    if (estado.can) h += `<div class="row"><span class="sw" style="${linea(LIM2(), 1.2, '2 2')}"></span>Parroquia (DPA)</div>`;
    lgBody.innerHTML = h + '</div>' + leyendaCapas();
  }

  // ---------------- datos ----------------
  async function json(url) { const r = await fetch(url, { cache: 'no-cache' });if (!r.ok) throw new Error(`${url} (${r.status})`); return r.json(); }
  async function csv(url) {
    try {
      const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) return [];
      const t = (await r.text()).replace(/^﻿/, '').trim();
      if (!t) return [];
      const filas = t.split(/\r?\n/).map(parseLinea);
      const cab = filas.shift();
      return filas.filter((f) => f.some((x) => x !== '')).map((f) => Object.fromEntries(cab.map((c, i) => [c, f[i] ?? ''])));
    } catch { return []; }
  }
  function parseLinea(l) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out;
  }
  const parKey = (c) => c.cod_parroquia || `${c.cod_canton}-${c.parroquia_dpa}`;
  const tipo = (r) => norm(r.tipo_vehiculo); // 'camioneta' | 'camion'
  const sumaN = (regs, k) => regs.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  // territorios con datos: alimentan los filtros (todas las provincias; cantones y parroquias con puntos, transporte o stock comprometido)
  function armarTerritorio() {
    const q = (r, par, pol) => ({ cod_prov: r.cod_prov, provincia_dpa: r.provincia_dpa, cod_canton: r.cod_canton, canton_dpa: r.canton_dpa, par, parroquia_dpa: r.parroquia_dpa, cod_poligono: pol });
    const base = [...CENTROS.map((c) => q(c, parKey(c), c.cod_poligono)), ...TRANS.map((r) => q(r))];
    // un mismo polígono DPA puede tener varias parroquias urbanas de centros: las demás fuentes agregan su cabecera
    const otras = [...PUNTOS, ...COMP, ...ENTR].map((r) => q(r, r.cod_parroquia || undefined, r.cod_parroquia || undefined));
    TERR = [...base, ...otras, ...DEMANDA.map((r) => ({ cod_prov: r.cod_prov, provincia_dpa: r.provincia_dpa }))];
  }
  const poligonoSel = () => estado.par && TERR.find((x) => x.par === estado.par)?.cod_poligono;
  // resumen de un polígono DPA para el tooltip del mapa (campo: cod_prov | cod_canton | par = código del polígono)
  function resumen(campo, k) {
    const v = vista(), es = (x) => (campo === 'par' ? x.cod_poligono || x.cod_parroquia : x[campo]) === k, uno = (L) => L.find((x) => x.cod_prov === k);
    const fin = (partes, vacio = 'Sin datos') => ({ hay: partes.length > 0, txt: partes.length ? `${partes.join('<br>')}<br><i>clic para filtrar</i>` : vacio });
    if (v === 'cap') {
      const P = CAP.filter((x) => incluye(x.tipo) && es(x)), n = (t) => P.filter((x) => x.tipo === t).length, ve = campo === 'par' ? [] : TRANS.filter(es);
      const c = n('Centro de acopio'), b = n('Bodega'), d = n('Dirección provincial');
      const nn = new Set(P.map((x) => x.n)), st = STOCK.filter((x) => nn.has(x.n)), su = sumaN(st, 'stock_total'), ig = sumaN(st, 'ingresos'), eg = sumaN(st, 'egresos');
      if (REP) return fin([c && `${c} centro(s) de acopio`, st.some(hay) && `<b>${stockTxt({ stock_total: su, agua_stock: sumaN(st, 'agua_stock'), otros_stock: sumaN(st, 'otros_stock') })}</b>`, ig && `kits recibidos: ${nf.format(ig)} · entregados: ${nf.format(eg)}`, b && `${b} bodega(s)`, d && `${d} dirección provincial`].filter(Boolean));
      return fin([c && `${c} centro(s) de acopio`, ig && `<b>${nf.format(su)} bienes en stock</b>`, ig && `ingresos: ${nf.format(ig)} · egresos: ${nf.format(eg)}`, b && `${b} bodega(s)`, d && `${d} dirección provincial`, ve.length && `${nf.format(sumaN(ve, 'operativos'))} vehículo(s) operativo(s)`].filter(Boolean));
    }
    if (v === 'comp') {
      const r = compFiltro().filter((x) => (campo === 'par' ? x.cod_parroquia : x[campo]) === k);
      return fin(r.length ? [...sumarPor(r, (x) => `${x.producto}|${x.unidad}`)].map(([p, s]) => `${esc(p.split('|')[0])}: ${nf.format(s)}`) : [], 'Sin stock comprometido');
    }
    if (v === 'senae') { const s = SENAE.filter((r) => r.cod_prov === k).reduce((a, r) => a + (Number(r.cantidad) || 0), 0); return fin(s ? [`${nf.format(s)} (cantidad registrada)`] : []); }
    if (v === 'dem') {
      const d = uno(DEMANDA), r = ENTR.filter((x) => (campo === 'par' ? x.cod_parroquia : x[campo]) === k);
      return fin([...(d ? [`${nf.format(+d.damnificadas)} personas damnificadas`, `${nf.format(+d.afectadas)} personas afectadas`] : []), ...(r.length ? [`<b>${nf.format(sumaN(r, 'kits'))} kits entregados</b>`, `${nf.format(sumaN(r, 'familias'))} familias atendidas`] : d ? ['Sin entregas registradas'] : [])], 'Sin entregas registradas');
    }
    if (v === 'desp') { const r = RUTAS.filter((x) => x.cod_prov === k); return fin(r.length ? [`${r.length} despacho(s) programado(s)`] : [], 'Sin despachos programados'); }
    const r = uno(brechas()); if (!r) return fin([]);
    return fin(v === 'disp' ? [`${nf.format(r.disp)} kits disponibles`] : [`${nf.format(r.disp)} kits disponibles de ${nf.format(r.req)} requeridos`, `Cobertura potencial: ${r.req ? pct(r.cob) : 'no aplica'}`, estado.bre === 'alertas' ? r.alerta.txt : r.sem.txt]);
  }
  const enProvCan = (r) => enProv(r) && (!estado.can || r.cod_canton === estado.can);

  // ---------------- filtros ----------------
  function dentro(lat, lon, anillo) { // punto en polígono (ray casting)
    let s = false;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      const [yi, xi] = [anillo[i].lat, anillo[i].lng], [yj, xj] = [anillo[j].lat, anillo[j].lng];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) s = !s;
    }
    return s;
  }
  // bodegas y direcciones provinciales entran en los totales, listados y descargas solo si se marcan en «Capas»
  const incluye = (tipo) => (tipo === 'Bodega' ? $('cBodegas').checked : tipo === 'Dirección provincial' ? $('cDirecciones').checked : true);
  const tiposVer = () => ['centros de acopio', ...(incluye('Bodega') ? ['bodegas'] : []), ...(incluye('Dirección provincial') ? ['direcciones provinciales'] : [])].join(', ').replace(/, ([^,]*)$/, ' y $1');
  function filtrados(tipo, sinCentro) { // puntos de capacidad institucional dentro del filtro y la búsqueda
    const t = norm(estado.txt), pol = poligonoSel();
    return CAP.filter((c) => (tipo ? c.tipo === tipo : incluye(c.tipo)) && (sinCentro || !estado.cen || c.n === estado.cen) && enProvCan(c) &&
      (!estado.par || (c.tipo === 'Centro de acopio' ? parKey(c) === estado.par : c.cod_parroquia === pol)) &&
      (!t || norm([c.nombre, c.direccion, c.ciudad, c.parroquia_pdf, c.parroquia_dpa, c.canton_dpa, c.prov_distrito, c.provincia_dpa, c.responsable].join(' ')).includes(t)));
  }
  function llenar(sel, pares, todos) {
    sel.innerHTML = `<option value="">${todos}</option>` +
      pares.sort((a, b) => a[1].localeCompare(b[1], 'es')).map(([v, t]) => `<option value="${esc(v)}">${esc(titulo(t))}</option>`).join('');
  }
  const unicos = (lista, kf, tf) => [...new Map(lista.map((c) => [kf(c), tf(c)])).entries()];
  function fijar(nivel, v, cen = null) {
    estado.cen = cen;
    if (nivel === 'prov') {
      estado.prov = v; estado.can = ''; estado.par = '';
      llenar($('fCan'), unicos(TERR.filter((c) => c.cod_prov === v && c.cod_canton), (c) => c.cod_canton, (c) => c.canton_dpa), 'Todos');
      $('fCan').disabled = !v; llenar($('fPar'), [], 'Todas'); $('fPar').disabled = true;
    } else if (nivel === 'can') {
      estado.can = v; estado.par = '';
      llenar($('fPar'), unicos(TERR.filter((c) => c.cod_canton === v && c.par), (c) => c.par, (c) => c.parroquia_dpa), 'Todas');
      $('fPar').disabled = !v;
    } else estado.par = v;
    $('fProv').value = estado.prov; $('fCan').value = estado.can; $('fPar').value = estado.par;
    resaltarSel(); pintarDpa(); actualizar(!cen);
  }
  // resalta en amarillo el territorio más detallado elegido
  function resaltarSel() {
    if (limites?.sel) { map.removeLayer(limites.sel); limites.sel = null; }
    if (!limites) return;
    let f = [];
    if (estado.par) {
      const c = TERR.find((x) => x.par === estado.par);
      f = DPA.par.features.filter((x) => c && x.properties.DPA_PARROQ === c.cod_poligono);
    } else if (estado.can) f = DPA.can.features.filter((x) => x.properties.DPA_CANTON === estado.can);
    else if (estado.prov) f = DPA.prov.features.filter((x) => x.properties.DPA_PROVIN === estado.prov);
    // borde oscuro debajo + ámbar intenso encima: se distingue sobre mapa claro, OSM y satélite
    if (f.length) limites.sel = L.featureGroup([
      L.geoJSON(f, { pane: 'dpa', interactive: false, style: { color: '#1F2330', weight: 7, opacity: 0.55, fill: false } }),
      L.geoJSON(f, { pane: 'dpa', interactive: false, style: { color: '#FFB000', weight: 3.5, opacity: 1, fill: true, fillColor: '#FFB000', fillOpacity: SOLO ? 0 : 0.07 } }),
    ]).addTo(map);
  }

  // ---------------- filtros desde el mapa (clic en provincia → cantón → parroquia) ----------------
  function pintarDpa() {
    if (capaDpa) map.removeLayer(capaDpa);
    let feats, campo, nivel, estilo, cuenta;
    if (!estado.prov || soloProv()) {
      feats = DPA.prov.features; campo = 'DPA_PROVIN'; nivel = 'prov'; cuenta = (k) => resumen('cod_prov', k);
      estilo = { color: LIM(), weight: 0, fillColor: '#454193', fillOpacity: 0 };
    } else if (!estado.can) {
      feats = DPA.can.features.filter((f) => f.properties.DPA_PROVIN === estado.prov); campo = 'DPA_CANTON'; nivel = 'can';
      cuenta = (k) => resumen('cod_canton', k);
      estilo = { color: LIM(), weight: fondoOsc() ? 1.4 : 1, dashArray: '4 3', fillColor: '#454193', fillOpacity: 0 };
    } else {
      feats = DPA.par.features.filter((f) => f.properties.DPA_CANTON === estado.can); campo = 'DPA_PARROQ'; nivel = 'par';
      cuenta = (k) => resumen('par', k);
      estilo = { color: LIM2(), weight: fondoOsc() ? 1.2 : 0.9, dashArray: '2 3', fillColor: '#454193', fillOpacity: 0 };
    }
    const nombre = (p) => p.DPA_DESPAR || p.DPA_DESCAN || p.DPA_DESPRO;
    capaDpa = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
      pane: 'clic', style: () => estilo,
      onEachFeature: (f, l) => {
        const k = f.properties[campo], s = cuenta(k), n = s.hay;
        l.bindTooltip(`<b>${esc(titulo(nombre(f.properties)))}</b><br>${s.txt}`, { sticky: true, className: 'tt' });
        l.on('mouseover', () => l.setStyle({ fillOpacity: n ? 0.12 : 0.04, weight: Math.max(estilo.weight, 1.5) }));
        l.on('mouseout', () => capaDpa.resetStyle(l));
        l.on('click', () => {
          if (!n) return;
          if (nivel !== 'par') return fijar(nivel, nivel === 'prov' && estado.prov === k ? '' : k);
          // parroquia: el polígono DPA puede reunir varias parroquias urbanas (cabecera cantonal)
          const keys = [...new Set(TERR.filter((c) => c.par && c.cod_poligono === k).map((c) => c.par))];
          if (keys.length === 1) fijar('par', keys[0]);
          else l.bindPopup(`<div class="pop"><h3>${esc(titulo(nombre(f.properties)))}</h3><p class="sub3">Este polígono de la DPA reúne ${keys.length} parroquias con datos. Elija una:</p>` +
            keys.map((q) => `<a href="#" class="lnk-par" data-k="${esc(q)}">${esc(titulo(TERR.find((c) => c.par === q).parroquia_dpa))}</a>`).join('<br>') + '</div>').openPopup();
        });
      },
    }).addTo(map);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('.lnk-par'); if (!a) return;
    e.preventDefault(); map.closePopup(); fijar('par', a.dataset.k);
  });

  // ---------------- marcadores ----------------
  // centros de acopio: esfera morada con su n.º si tienen bienes en stock y círculo claro con borde morado si no tienen
  const stockSel = () => { const v = new Set(filtrados('Centro de acopio').map((c) => c.n)); return STOCK.filter((s) => v.has(s.n)); };
  const corteStock = () => (STOCK.length ? [fecha(STOCK[0].fecha_corte), STOCK[0].hora_corte].filter(Boolean).join(', ') : '');
  const hay = (s) => s.stock_total + (s.agua_stock || 0) + (s.otros_stock || 0) > 0, conStock = (c) => !!c.stock && hay(c.stock); // reporte: kits, agua u otros bienes
  const kitsTxt = (n) => `${nf.format(n)} kit${n === 1 ? '' : 's'}`;
  const stockTxt = (s) => (REP ? [s.stock_total && kitsTxt(s.stock_total), s.agua_stock && `${nf.format(s.agua_stock)} de agua`, s.otros_stock && `${nf.format(s.otros_stock)} otros bienes`].filter(Boolean).join(' · ') : `${nf.format(s.stock_total)} bienes`) + ' en stock';
  // kits estimados del reporte (desde el corte 30/12/2026 17:02): 1 por cada 6 artículos sueltos de alimentación y aseo. Solo se separan a nivel nacional
  const enStock = () => (REP && RESUMEN.find((r) => r.etapa === 'En stock')) || {};
  const hayEst = () => Number(enStock().kits_estimados) > 0;
  const conEst = (t) => t + (hayEst() ? ' (incluye estimados)' : '');
  const notaEst = (nac) => !hayEst() ? '' : `<p class="nota-est">${nac ? `<b>${nf.format(Number(enStock().kits_constan))}</b> constan como kit y <b>${nf.format(Number(enStock().kits_estimados))}</b> son estimados: 1 kit por cada 6 artículos sueltos de alimentación y aseo.` : 'Puede incluir kits estimados (1 por cada 6 artículos sueltos de alimentación y aseo). El reporte los separa solo a nivel nacional.'}</p>`;
  const recibio = (c) => REP && !!c.stock && c.stock.recibio > 0; // ya recibió traslados de otros centros: esfera dorada, aunque los haya entregado todos
  const sinTxt = (c) => (c.stock && (c.stock.ingresos || c.stock.egresos || recibio(c)) ? 'Sin bienes en stock' : 'Sin bienes registrados');
  const escZoom = () => { const z = map.getZoom(); return (z < 6 ? 0.62 : z < 7 ? 0.78 : z < 8 ? 0.95 : 1.15) * (innerWidth < 760 ? 0.85 : 1); };
  // todas las esferas tienen el mismo tamaño; el color dice si hay bienes
  const radioC = () => 12 * escZoom();
  function svgCentro(txt, r, con, sel, rec) { // sel: aro turquesa, como la selección de ArcGIS
    const R = r + (sel ? 6 : 2), fs = Math.min(15, Math.max(8, r * (txt.length > 2 ? 0.7 : 0.95)));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${2 * R}" height="${2 * R}" viewBox="${-R} ${-R} ${2 * R} ${2 * R}">` +
      (con || rec ? '<defs><radialGradient id="gc-s" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#CDB4F5"/><stop offset=".45" stop-color="#6A2FB5"/><stop offset="1" stop-color="#3B0F6B"/></radialGradient><radialGradient id="gc-r" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#FFEDB3"/><stop offset=".45" stop-color="#F5B325"/><stop offset="1" stop-color="#C98A00"/></radialGradient></defs>' : '') +
      (sel ? `<circle r="${r + 3}" fill="none" stroke="#007C89" stroke-width="5.6"/><circle r="${r + 2.8}" fill="none" stroke="#00FFFF" stroke-width="4"/>` : '') +
      `<circle r="${r}" fill="${rec ? 'url(#gc-r)' : con ? 'url(#gc-s)' : '#F5F3FC'}" stroke="${con || rec ? '#fff' : '#6C63C7'}" stroke-width="1.6"/>` +
      `<text y="${fs * 0.36}" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-size="${fs}" font-weight="${con || rec ? 800 : 600}" fill="${rec ? '#3B2500' : con ? '#fff' : '#454193'}">${txt}</text></svg>`;
  }
  const desp = new Map(); // n.º -> desplazamiento en píxeles para que los números no se tapen
  function icono(c, sel) {
    const r = radioC(), R = r + (sel ? 6 : 2), [dx, dy] = desp.get(c.n) || [0, 0];
    return L.divIcon({ className: 'ec', html: svgCentro(String(c.n), r, conStock(c), sel, recibio(c)), iconSize: [2 * R, 2 * R], iconAnchor: [R - dx, R - dy], popupAnchor: [dx, dy - r] });
  }
  // separa los números que se taparían en el nivel de acercamiento actual; al acercarse, cada uno queda en su ubicación
  let nodos = [];
  function separar() {
    if (!capa || !nodos.length) return;
    const P = nodos.map((c) => map.project([c.lat, c.lon])), r = nodos.map(() => radioC() + 1);
    const Q = P.map((p, i) => [p.x + 0.5 * Math.cos(i * 2.4), p.y + 0.5 * Math.sin(i * 2.4)]), m = r.map((x) => 1 / (x * x));
    for (let it = 0; it < 500; it++) {
      let mov = 0;
      for (let i = 0; i < Q.length; i++) for (let j = i + 1; j < Q.length; j++) {
        const dx = Q[i][0] - Q[j][0], dy = Q[i][1] - Q[j][1], d = Math.hypot(dx, dy) || 0.01, f = r[i] + r[j] - d;
        if (f <= 0) continue;
        const a = m[i] / (m[i] + m[j]), ux = dx / d, uy = dy / d; mov = Math.max(mov, f);
        Q[i][0] += ux * f * a; Q[i][1] += uy * f * a; Q[j][0] -= ux * f * (1 - a); Q[j][1] -= uy * f * (1 - a);
      }
      if (mov < 0.3) break;
      if (it < 350) Q.forEach((q, i) => { q[0] += (P[i].x - q[0]) * 0.03; q[1] += (P[i].y - q[1]) * 0.03; });
    }
    nodos.forEach((c, i) => {
      let dx = Q[i][0] - P[i].x, dy = Q[i][1] - P[i].y; if (Math.hypot(dx, dy) < 1.5) dx = dy = 0;
      desp.set(c.n, [dx, dy]); marcadores.get(c.n).setIcon(icono(c, estado.sel === c.n));
    });
  }
  // exposición a amenazas (script 15): categoría más alta a 200 m o menos del centro
  const expoTxt = (v) => (!v || v === 'Sin evaluar' ? 'Sin evaluar (zona no valorada en la capa)' : v === 'Sin susceptibilidad' ? 'No · sin susceptibilidad' : `Sí · susceptibilidad ${v.toLowerCase()}`);
  function expoHtml(v, k) {
    const c = CAPAS[k].cats.find((x) => x[1] === v);
    return `${c ? `<span class="sw-exp" style="${SOLO ? muestra(c) : `background:${c[2]}`}"></span>` : ''}${esc(expoTxt(v))}`;
  }
  // ingresos − egresos = stock, en forma de resta
  const resta = (s) => `<table class="resta"><tr><td>Ingresos</td><td>${nf.format(s.ingresos)}</td></tr><tr><td>− Egresos</td><td>${nf.format(s.egresos)}</td></tr><tr class="t"><td>= Stock</td><td>${nf.format(s.stock_total)}</td></tr></table>`;
  // grupos de bienes (tipo_bien); clic en un grupo: detalle de lo que contiene
  let NUM = [['ingresos', 'Ingresos'], ['egresos', 'Egresos'], ['stock_total', 'Stock']], NUM_G = NUM; // NUM_G: columnas por grupo de bienes
  // reporte: movimiento de kits del centro, con lo que llegó de otros centros o salió hacia ellos. El agua y los otros bienes se reportan solo en stock
  const conKits = (s) => s.ingresos || s.egresos || s.stock_total || s.tras_recibidos || s.tras_enviados || s.por_recibir;
  const cifras = (s) => !conKits(s) ? '<p class="note" style="margin-bottom:8px">Sin kits registrados.</p>' : `<table class="resta">${[['Kits recibidos', s.ingresos, 1], ['Llegaron de otros centros', s.tras_recibidos], ['Kits entregados', s.egresos, 1], ['Enviados a otros centros', s.tras_enviados], ['Por entregar', s.por_entregar], ['Kits en stock', s.stock_total, 1, 't'], ['Por recibir de otros centros', s.por_recibir]]
    .filter((x) => x[1] || x[2]).map(([t, v, , c]) => `<tr${c ? ` class="${c}"` : ''}><td>${t}</td><td>${nf.format(v)}</td></tr>`).join('')}</table>`;
  // traslados entre centros del territorio filtrado o, con un centro elegido, solo los suyos
  const traslDe = (v) => TRASL.filter((t) => v.has(t.n_origen) || v.has(t.n_destino));
  // flechas de los traslados: del centro de origen al de destino (no son el recorrido por carretera), una por par de centros y estado.
  // Se calculan en píxeles para que nazcan y terminen en el borde de la esfera aunque el mapa la haya separado: se redibujan con cada zoom
  let capaTras, estTras = new Set(); // estTras: estados que se ven, para la leyenda
  const camino = (t) => t.estado !== 'Recibido'; // todo o una parte sigue en camino
  const llegada = (t) => `Enviado <b>${nf.format(t.enviados)}</b> · Llegó <b class="tl-si">${nf.format(t.recibidos)}</b> · Falta <b${t.por_recibir ? ' class="tl-no"' : ''}>${nf.format(t.por_recibir)}</b>`;
  const TRAS_EST = { 'En camino': ['#E0148A', '#8E0755'], 'Recibido en parte': ['#F2701D', '#8A3300'], Recibido: ['#FFB400', '#8A5A00'] }; // color y contorno
  const conTras = () => REP && vista() === 'cap' && $('cTras').checked;
  function pintarFlechas() {
    if (!REP) return;
    capaTras ||= L.layerGroup().addTo(map); capaTras.clearLayers(); estTras.clear(); if (!conTras()) return;
    rendRutas ||= L.svg({ pane: 'rutas' });
    const c = CENTROS.find((x) => x.id === estado.det), terr = traslDe(new Set(stockSel().map((s) => s.n))), suyos = c ? traslDe(new Set([c.n])) : [], G = new Map();
    (suyos.length ? suyos : terr).forEach((t) => { estTras.add(t.estado); const k = `${t.n_origen}|${t.n_destino}|${t.estado}`; if (!G.has(k)) G.set(k, []); G.get(k).push(t); });
    const px = (n) => { const x = CENTROS.find((y) => y.n === n), [dx, dy] = desp.get(n) || [0, 0]; return map.project([x.lat, x.lon]).add([dx, dy]); }, radio = (n) => radioC() + (estado.sel === n ? 7 : 2);
    const F = [...G.values()].filter(([t]) => marcadores.has(t.n_origen) && marcadores.has(t.n_destino)).map((T) => ({ T, a: px(T[0].n_origen), b: px(T[0].n_destino), k: 0.22 }));
    // varias flechas al mismo centro: se abren en abanico para que no se encimen
    const D = new Map(); F.forEach((f) => { const d = f.T[0].n_destino; if (!D.has(d)) D.set(d, []); D.get(d).push(f); });
    D.forEach((S) => {
      if (S.length < 2) return;
      const ang = (f) => Math.atan2(f.a.y - f.b.y, f.a.x - f.b.x), a0 = ang(S[0]); S.forEach((f) => { const x = ang(f) - a0; f.g = Math.atan2(Math.sin(x), Math.cos(x)); });
      S.sort((x, y) => x.g - y.g).forEach((f, i) => { f.k = -0.34 + (0.68 * i) / (S.length - 1); });
    });
    F.sort((x, y) => camino(x.T[0]) - camino(y.T[0])).forEach(({ T, a, b, k }) => {
      const t = T[0], o = t.n_origen, d = t.n_destino, dist = a.distanceTo(b) || 1, q = Math.sign(k) * Math.min(Math.abs(k) * dist, 120), cx = (a.x + b.x) / 2 + ((b.y - a.y) / dist) * q, cy = (a.y + b.y) / 2 - ((b.x - a.x) / dist) * q;
      const P = Array.from({ length: 401 }, (_, i) => { const s = i / 400, u = 1 - s; return L.point(u * u * a.x + 2 * u * s * cx + s * s * b.x, u * u * a.y + 2 * u * s * cy + s * s * b.y); }).filter((p) => p.distanceTo(a) >= radio(o) && p.distanceTo(b) >= radio(d));
      const fin = P[P.length - 1], largo = P.length > 1 ? P[0].distanceTo(fin) : 0;
      if (largo < 12) return; // esferas casi juntas: la flecha aparece al acercarse
      const [col, borde] = TRAS_EST[t.estado] || TRAS_EST.Recibido, h = Math.max(9.5, Math.min(15.5, largo * 0.43)), w = 1.5 + (h - 9.5) * 0.12; // punta y grosor según el largo disponible
      const LP = P.filter((p) => p.distanceTo(fin) >= h * 0.72), base = LP[LP.length - 1] || P[0], m = fin.distanceTo(base) || 1, ux = (fin.x - base.x) / m, uy = (fin.y - base.y) / m;
      const en = (x, y) => map.unproject(L.point(fin.x - ux * x - uy * y, fin.y - uy * x + ux * y)), punta = [en(0, 0), en(h, h * 0.48), en(h * 0.76, 0), en(h, -h * 0.48)], LL = LP.map((p) => map.unproject(p));
      const op = { pane: 'rutas', renderer: rendRutas, noClip: true, smoothFactor: 0, opacity: 1, fillOpacity: 1, lineJoin: 'round', lineCap: 'round' };
      // de abajo hacia arriba: halo blanco, contorno oscuro y color; siempre en línea sólida
      [[w + 3, '#fff', 3.2], [w + 1, borde, 1]].forEach(([g, x, r]) => { L.polyline(LL, { ...op, color: x, weight: g, interactive: false }).addTo(capaTras); L.polygon(punta, { ...op, color: x, fillColor: x, weight: r, interactive: false }).addTo(capaTras); });
      const txt = `<b>${o}. ${esc(t.origen)} → ${d}. ${esc(t.destino)}</b><br>${esc(t.estado)}${T.length > 1 ? `: ${T.length} traslados` : ''}` + T.map((x) => `<div class="tl-t">${fecha(x.fecha)} · ${esc(x.detalle)}<br>${llegada(x)}</div>`).join('');
      [L.polyline(LL, { ...op, color: col, weight: w, className: 'fl-tras' }), L.polygon(punta, { ...op, stroke: false, fillColor: col })].forEach((x) => x.bindTooltip(txt, { sticky: true, className: 'tt' }).addTo(capaTras));
    });
  }
  function pintarTraslados() {
    if (!REP) return;
    pintarFlechas();
    const c = CENTROS.find((x) => x.id === estado.det), T = traslDe(new Set(c ? [c.n] : stockSel().map((s) => s.n))).sort((a, b) => camino(b) - camino(a) || b.fecha.localeCompare(a.fecha) || b.kits - a.kits);
    const cen = (n, t) => `<span class="num">${n}</span>${esc(t)}`, E = T.filter(camino), k = E.length, pr = sumaN(E, 'kits_por_recibir');
    // cuánto llegó y cuánto falta: por tipo de ayuda a nivel nacional; con filtro, el reporte solo permite sumar los bienes
    const nac = !c && T.length === TRASL.length, et = (e) => RESUMEN.find((r) => r.etapa === `Traslados: ${e}`), [en, si, no] = ['enviado', 'llegó', 'falta'].map(et);
    const tot = (k) => sumaN(T, k), filas = [...(nac && en && si && no ? [['kits', 'Kits'], ['agua', 'Agua (envases)'], ['articulos', 'Otros artículos'], ['otros', 'Otros bienes']].map(([k, x]) => [x, en[k], si[k], no[k]]) : []), ['Total de bienes', tot('enviados'), tot('recibidos'), tot('por_recibir')]];
    const cuadro = `<table class="sen-tab tl-tab"><thead><tr><th></th><th>Enviado</th><th>Llegó</th><th>Falta</th></tr></thead><tbody>${filas.map(([x, ...v], i) => `<tr${i === filas.length - 1 ? ' class="t"' : ''}><td>${x}</td>${v.map((y) => `<td>${nf.format(Number(y) || 0)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    $('totTrasl').textContent = nf.format(T.length);
    $('traslados').innerHTML = (c ? `<p class="note" style="margin:0 0 6px">Solo los del centro ${c.n}. ${esc(c.ciudad)}.</p>` : '') + (T.length ? `<p class="bie-res">${k ? `<b>${k}</b> traslado(s) con ayuda por recibir${pr ? `, entre ella <b>${kitsTxt(pr)}</b>` : ''}` : 'Todos los traslados fueron recibidos'}</p>${cuadro}<div class="caja-t">` +
      T.map((t) => `<details class="tras"><summary><span class="tras-r">${cen(t.n_origen, t.origen)} <i>→</i> ${cen(t.n_destino, t.destino)}</span><span class="tras-d"><b>${t.kits ? kitsTxt(t.kits) + (t.enviados > t.kits ? ' y más' : '') : t.detalle.includes(' · ') ? 'Varios bienes' : esc(t.detalle)}</b> · ${fecha(t.fecha)}<em class="${t.estado === 'En camino' ? 'cam' : camino(t) ? 'par' : ''}">${esc(t.estado)}</em></span><span class="tl-l">${llegada(t)}</span><span class="tl-b"><i style="width:${t.enviados ? Math.min(100, (100 * t.recibidos) / t.enviados) : 0}%"></i></span></summary><p>${esc(t.detalle)}<br><small>${esc(t.codigo)}</small></p></details>`).join('') +
      '</div><p class="note">Clic en un traslado para ver qué lleva. En el total, cada kit cuenta como un bien; «Otros artículos» son los de alimentación y aseo que no van en kit.</p>' : '<p class="empty">Sin traslados registrados.</p>');
  }
  function gruposHtml(B) {
    if (!B.length) return '<p class="empty">Sin bienes registrados.</p>';
    const cel = (L) => NUM_G.map(([k]) => `<b>${nf.format(sumaN(L, k))}</b>`).join(''), por = (L, k) => { const m = new Map(); L.forEach((x) => { if (!m.has(x[k])) m.set(x[k], []); m.get(x[k]).push(x); }); return [...m].sort((a, b) => sumaN(b[1], 'stock_total') - sumaN(a[1], 'stock_total')); };
    // reporte: kits, agua y otros bienes por separado, sin un total que mezcle unidades
    if (REP) return `<div class="gb gb-1"><div class="gb-f gb-c"><span>Qué hay</span><b>En stock</b></div>` + ['Kits', 'Agua', 'Otros bienes'].map((t) => [t, B.filter((x) => x.tipo_bien === t)]).filter(([, L]) => L.length).map(([t, L]) =>
      `<details${t === 'Kits' ? ' open' : ''}><summary class="gb-f"><span>${t}</span>${cel(L)}</summary>${por(L, 'bien').map(([b, D]) => `<div class="gb-f gb-d"><span>${esc(b)}</span>${cel(D)}</div>`).join('')}</details>`).join('') + '</div>';
    return `<div class="gb"><div class="gb-f gb-c"><span>Grupo de bienes</span>${NUM_G.map((x) => `<b>${x[1]}</b>`).join('')}</div>` +
      por(B, 'tipo_bien').map(([t, L]) => `<details><summary class="gb-f"><span>${esc(t)}</span>${cel(L)}</summary>${por(L, 'bien').map(([b, D]) => `<div class="gb-f gb-d"><span>${esc(b)}</span>${cel(D)}</div>`).join('')}</details>`).join('') +
      `<div class="gb-f gb-t"><span>Total</span>${cel(B)}</div></div>`;
  }
  // ventana de un centro, bodega o dirección provincial: nombre, ubicación, «Cómo llegar» y, al desplegar, ingresos, egresos y stock
  function popupCap(c) {
    const fila = (k, v) => (v ? `<tr><td>${k}</td><td>${esc(v)}</td></tr>` : '');
    return `<div class="pop"><h3>${c.n ? `${c.n}. ` : ''}${esc(c.nombre)}</h3><table>${fila('Provincia', titulo(c.provincia_dpa))}${fila('Cantón', titulo(c.canton_dpa))}${fila('Parroquia', titulo(c.parroquia_dpa))}${fila('Dirección', c.direccion)}</table>` +
      `<div class="acciones"><a class="a1" href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}" target="_blank" rel="noopener">Cómo llegar</a></div>` +
      (c.stock && !SOLO ? `<details class="mas"><summary>Ingresos, egresos y stock</summary>${resta(c.stock)}<p class="sub3">Corte: ${corteStock()}. El detalle por grupo está en el panel derecho.</p></details>` : '') + '</div>';
  }
  // al desplegar la ventana crece: se reubica para que no se salga del mapa
  document.addEventListener('toggle', (e) => { if (!e.target.matches?.('.pop details.mas')) return; const p = map._popup; if (p?.isOpen()) { p._updateLayout(); p._updatePosition(); p._adjustPan(); } }, true);
  // nivel de la advertencia del INAMHI en el punto (el archivo se descarga al elegir el primer punto)
  let alertaGj = null;
  async function alertaEn(c) {
    alertaGj ||= json(CAPAS.advertencia.url).catch((e) => { alertaGj = null; throw e; });
    const gj = await alertaGj;
    const nivEn = (la, lo) => { const en = (pol) => dentro(la, lo, pol[0].map(([x, y]) => ({ lat: y, lng: x }))) && !pol.slice(1).some((h) => dentro(la, lo, h.map(([x, y]) => ({ lat: y, lng: x }))));
      return gj.features.filter(({ geometry: g }) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some(en)).map((f) => f.properties.level); };
    let niv = new Set(nivEn(c.lat, c.lon));
    // punto justo en la orilla, fuera del borde dibujado: toma la zona que está a unos 20 m
    if (!['Crítico', 'Muy Alto', 'Alto', 'Medio'].some((k) => niv.has(k))) niv = new Set([...niv, ...[[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]].flatMap(([a, b]) => nivEn(c.lat + a * 0.00018, c.lon + b * 0.00018))]);
    const p = gj.features[0].properties, n = ['Crítico', 'Muy Alto', 'Alto', 'Medio'].find((x) => niv.has(x));
    const t = `${n ? `nivel ${n.toLowerCase()}` : 'fuera de las zonas de la advertencia'}${niv.has('Crecida') ? ', en zona de crecida' : ''}`;
    if (SOLO && !vencida(p)) { // mismos colores y nombres que la leyenda
      const cats = CAPAS.advertencia.cats.filter((x) => x[0] === n || (x[0] === 'Crecida' && niv.has('Crecida'))).sort((a, b) => (a[0] === 'Crecida') - (b[0] === 'Crecida'));
      return (cats.map((x) => `<span class="al-f"><span class="sw-exp" style="${muestra(x).replace(/"/g, '&quot;')}"></span>${esc(x[1])}</span>`).join('') || '<span class="al-f">Fuera de las zonas de la advertencia</span>') + `<small class="al-v">Advertencia n.º ${esc(p.no)}, hasta el ${esc(fechaHora(p.end))}</small>`;
    }
    return vencida(p) ? `<span class="venc">Sin alerta vigente en el mapa.</span> Última cargada: n.º ${esc(p.no)}, ${t} (venció el ${esc(fechaHora(p.end).slice(0, 10))})`
      : `${t[0].toUpperCase()}${t.slice(1)} · advertencia n.º ${esc(p.no)}, hasta el ${esc(fechaHora(p.end))}`;
  }
  function pintarDetalle() {
    pintarTraslados();
    const c = CAP.find((x) => x.id === estado.det);
    if (!c) { $('detalle').innerHTML = '<p class="empty">Haga clic en un punto del mapa para ver su horario, responsable y exposición a amenazas.</p>'; return; }
    const f = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    const bie = c.tipo !== 'Centro de acopio' ? '' : c.stock.ingresos || conStock(c) || c.stock.por_recibir || recibio(c) ? (REP ? cifras : resta)(c.stock) + (REP && conKits(c.stock) ? notaEst(false) : '') + (REP && !conStock(c) ? '<p class="note" style="margin-bottom:8px">Sin bienes en stock al corte.</p>' : gruposHtml(BIENES.filter((b) => b.n === c.n)) + '<p class="note">Clic en un grupo para ver lo que contiene.</p>') : '<p class="note" style="margin-bottom:8px">Sin bienes registrados.</p>';
    $('detalle').innerHTML = `<div class="det"><h3>${c.n ? `${c.n}. ` : ''}${esc(c.nombre)}</h3><p class="tp">${esc(titulo(c.canton_dpa))} · ${esc(titulo(c.provincia_dpa))}</p>${bie}<dl>` +
      f('Responsable', esc(c.responsable)) + f('Días de atención', esc(c.dias_atencion)) + f('Horario', esc(c.horario)) +
      f('Inundaciones', expoHtml(c.exp_inund, 'inundaciones')) + f('Movimientos en masa', expoHtml(c.exp_movma, 'movmasa')) +
      '<dt>Alerta meteorológica</dt><dd id="detAlerta">Consultando…</dd></dl><p class="note">Exposición a 200 m o menos del punto.</p></div>';
    alertaEn(c).catch(() => 'No disponible').then((t) => { if (estado.det === c.id && $('detAlerta')) $('detAlerta').innerHTML = t; });
  }
  // si la leyenda no deja espacio para la ventana de un centro (pantallas bajas o celular), se minimiza al abrirla
  const cabeLeyenda = () => innerWidth >= 760 && map.getSize().y - document.querySelector('.legend.centro').offsetHeight > 400;
  function crearCapa() { capa = L.layerGroup(); map.on('popupopen', () => { const lg = document.querySelector('.legend.centro'); if (!lg.classList.contains('min') && !cabeLeyenda()) lg.querySelector('.lg-h').click(); }); map.on('zoomend', () => { if (vista() !== 'cap') return; separar(); pintarFlechas(); capaCoro?.setStyle({ fillOpacity: opCoro() }); }); }
  function pintarPuntos(ajustar) {
    capa.clearLayers(); marcadores.clear();
    const lista = filtrados('Centro de acopio'), todos = filtrados();
    // centros de otras provincias que son origen o destino de un traslado del territorio filtrado
    const nn = new Set(lista.map((c) => c.n)), otros = new Set(conTras() ? traslDe(nn).flatMap((t) => [t.n_origen, t.n_destino]).filter((n) => !nn.has(n)) : []);
    nodos = [...lista, ...CENTROS.filter((c) => otros.has(c.n))]; const mg = margenes(), lg = document.querySelector('.legend.centro'), pad = { autoPanPaddingTopLeft: [mg.paddingTopLeft[0] - 8, innerWidth < 760 ? 112 : SOLO ? 64 : 12], autoPanPaddingBottomRight: [mg.paddingBottomRight[0] - 8, cabeLeyenda() ? lg.offsetHeight + 45 : 12] }; // la ventana no queda debajo de los paneles, los botones ni la leyenda
    nodos.forEach((c) => {
      const con = conStock(c), m = L.marker([c.lat, c.lon], { icon: icono(c, estado.sel === c.n), riseOnHover: true, zIndexOffset: estado.sel === c.n ? 9000 : con || recibio(c) ? 5000 : 0, alt: `Centro de acopio ${c.n}, ${c.ciudad}` })
        .bindTooltip(`<b>${c.n}. ${esc(c.ciudad)}</b><br>${con ? stockTxt(c.stock) : sinTxt(c)}`, { className: 'tt', direction: 'top', offset: [0, -10] })
        .bindPopup(() => popupCap(c), { maxWidth: 320, minWidth: 230, ...pad })
        .on('click', () => seleccionar(c.n, false));
      marcadores.set(c.n, m); m.addTo(capa);
    });
    separar();
    $('nCentros').textContent = nf.format(lista.length);
    if (ajustar) {
      const filtro = estado.prov || estado.can || estado.par || estado.txt;
      const op = margenes();
      if (limites.sel && !estado.txt) map.flyToBounds(limites.sel.getBounds(), op);
      else if (todos.length && filtro) map.flyToBounds(L.latLngBounds(todos.map((c) => [c.lat, c.lon])).pad(0.25), { ...op, maxZoom: 15 });
      else if (!filtro) verPais(true);
    }
  }
  // margen para que el área no quede debajo de los paneles abiertos
  function margenes() {
    const b = document.body.classList, w = (s) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(s)) || 0;
    const izq = b.contains('panel-abierto') && innerWidth >= 760 ? w('--w-izq') : 0, der = b.contains('info-abierta') && innerWidth >= 760 ? w('--w-der') : 0;
    return { paddingTopLeft: [izq + 20, 20], paddingBottomRight: [der + 20, 60], duration: 0.6 };
  }
  // vista nacional: todo el país con Galápagos, por encima de la leyenda
  let continente;
  function verPais(animar) {
    if (SOLO) { // sin Galápagos, que no tiene centros; a la derecha queda espacio para la leyenda
      continente ||= L.geoJSON({ type: 'FeatureCollection', features: DPA.prov.features.filter(({ properties: { DPA_PROVIN: k } }) => +k >= 1 && +k <= 24 && k !== '20') }).getBounds();
      const m = margenes(), pc = innerWidth >= 760, o = { paddingTopLeft: [m.paddingTopLeft[0] - 8, 12], paddingBottomRight: [m.paddingBottomRight[0] + (pc ? -8 : -10), pc ? 12 : 60], duration: 0.6 };
      if (animar) map.flyToBounds(continente, o); else map.fitBounds(continente, { ...o, animate: false });
      return;
    }
    const op = margenes(), lg = document.querySelector('.legend.centro');
    op.paddingTopLeft[0] -= 10; op.paddingBottomRight[0] -= 10;
    op.paddingBottomRight[1] = Math.max(60, Math.min(lg.offsetHeight + 30, map.getSize().y * 0.5));
    // si cabe sin alejar más, baja un poco para que los botones no tapen Galápagos
    const zoomCon = (arriba) => map.getBoundsZoom(provLayer.getBounds(), false, L.point(op.paddingTopLeft[0] + op.paddingBottomRight[0], arriba + op.paddingBottomRight[1]));
    if (zoomCon(86) === zoomCon(20)) op.paddingTopLeft[1] = 86;
    if (animar) map.flyToBounds(provLayer.getBounds(), op); else map.fitBounds(provLayer.getBounds(), { ...op, animate: false });
  }
  function seleccionar(n, volar = true) {
    const prev = estado.sel; estado.sel = n; estado.det = CENTROS.find((x) => x.n === n)?.id || ''; pintarDetalle();
    $('rDes').value = String(n); $('rDesTxt').hidden = true; $('rError').textContent = ''; // el centro elegido queda como destino de la ruta
    for (const k of [prev, n]) {
      const m = marcadores.get(k); const c = CENTROS.find((x) => x.n === k);
      if (m && c) { m.setIcon(icono(c, k === n)); m.setZIndexOffset(k === n ? 9000 : conStock(c) || recibio(c) ? 5000 : 0); } // el elegido queda encima
    }
    marcarLista(); pintarLeyenda();
    if (volar) {
      const m = marcadores.get(n); if (!m) return;
      map.closePopup();
      if (!map.hasLayer(capa)) { $('cCentros').checked = true; capa.addTo(map); separar(); pintarLeyenda(); }
      map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 15), { duration: 0.6 }); map.once('moveend', () => marcadores.get(n) === m && m.openPopup()); // si se limpió el filtro en el camino, no hace nada
    }
  }

  // ---------------- panel derecho ----------------
  function pintarPanel() {
    const lista = filtrados();
    const P = TERR.find((c) => c.cod_prov === estado.prov), C = TERR.find((c) => c.cod_canton === estado.can);
    const Q = TERR.find((c) => c.par === estado.par);
    $('ambito').innerHTML = Q ? `Parroquia ${esc(titulo(Q.parroquia_dpa))}<small>${esc(titulo(Q.canton_dpa))} · ${esc(titulo(Q.provincia_dpa))}</small>`
      : C ? `Cantón ${esc(titulo(C.canton_dpa))}<small>${esc(titulo(C.provincia_dpa))}</small>`
      : P ? `Provincia ${esc(titulo(P.provincia_dpa))}<small>Ecuador</small>` : 'Nivel nacional<small>Ecuador</small>';
    const cen = CENTROS.find((x) => x.n === estado.cen); if (cen) $('ambito').innerHTML += `<small>· solo el centro de acopio ${cen.n}. ${esc(cen.ciudad)}</small>`;

    ({ cap: panelCap, dem: panelDem, comp: panelComp, senae: panelSenae, disp: panelDisp, desp: panelDesp, bre: panelBre })[vista()]();
  }
  const ICO = { agua: '<path d="M10 3h4v3l2 3v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l2-3zM8 13h8"/>', tras: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600M17 19a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600"/>', caja: '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>', cajaOk: '<path d="M20 11V8l-8-4-8 4v8l8 4M4 8l8 4 8-4M12 12v8M14.500 17.500l2 2 4-4.500"/>', entra: '<path d="M12 4v10M8 10.500l4 4 4-4M4 15v5h16v-5"/>', sale: '<path d="M12 14.500V4M8 8l4-4 4 4M4 15v5h16v-5"/>',
    centro: '<path d="M4 20V9l8-5 8 5v11M4 20h16M8 20v-7h8v7M8 16.500h8"/>', oficina: '<path d="M6 20V4h12v16M4 20h16M10 8h.1M14 8h.1M10 12h.1M14 12h.1M10.500 20v-4h3v4"/>', bodega: '<path d="M3 20V9l9-4 9 4v11M3 20h18M7 20v-8h10v8M7 16h10"/>' };
  const kpis = (L) => ($('kpis').innerHTML = L.map(([v, t, c = '', ic]) => `<div class="kpi ${c}">${ic ? `<span class="kpi-ic" aria-hidden="true"><svg viewBox="0 0 24 24">${ICO[ic]}</svg></span>` : ''}<span class="kpi-t"><span class="kpi-v">${typeof v === 'number' ? nf.format(v) : v}</span><span class="kpi-l">${t}</span></span></div>`).join(''));
  const clicProv = (sel) => document.querySelectorAll(`${sel} [data-k]`).forEach((b) => (b.onclick = () => fijar('prov', b.dataset.k === estado.prov ? '' : b.dataset.k)));
  const marcarLista = () => document.querySelectorAll('#lista .it').forEach((e) => e.classList.toggle('sel', e.dataset.id === estado.det));
  // barras horizontales por territorio: filas [código, nombre, valor, color]
  function barras(filas, sel = '') {
    const max = Math.max(...filas.map((f) => f[2]), 1);
    return filas.map(([k, nom, v, col]) => `<div class="bar${k && k === sel ? ' sel' : ''}${k ? '' : ' fija'}"${k ? ` data-k="${esc(k)}"` : ''} title="${esc(nom)}: ${nf.format(v)}"><span class="lb">${esc(nom)}</span>` +
      `<span class="tr"><span class="fl" style="width:${(100 * v) / max}%;background:${!sel || k === sel ? col : '#cfccf1'}"></span></span><span class="vl">${nf.format(v)}</span></div>`).join('');
  }
  const sumarPor = (regs, kf, campo = 'cantidad') => { const m = new Map(); regs.forEach((r) => m.set(kf(r), (m.get(kf(r)) || 0) + (Number(r[campo]) || 0))); return m; };

  // ---------------- 1. capacidad institucional ----------------
  // listado de la izquierda: centros por provincia. Clic en la provincia o en un centro: el mapa y los indicadores muestran solo eso
  function elegirCentro(n) {
    const c = CENTROS.find((x) => x.n === n); map.closePopup();
    if (estado.cen === n) { estado.sel = null; estado.det = ''; fijar('prov', c.cod_prov); return; }
    if (estado.prov === c.cod_prov) { estado.cen = n; actualizar(false); } else fijar('prov', c.cod_prov, n);
    seleccionar(n);
  }
  function pintarNombres() {
    const L = filtrados('Centro de acopio', true), caja = $('nombres'), y = caja.scrollTop, g = new Map();
    L.forEach((c) => { if (!g.has(c.cod_prov)) g.set(c.cod_prov, []); g.get(c.cod_prov).push(c); });
    const cls = (c) => (recibio(c) ? 's r' : conStock(c) ? 's' : ''), tit = (c) => (conStock(c) ? stockTxt(c.stock) : sinTxt(c));
    $('totNombres').textContent = nf.format(L.length);
    $('btnTodos').hidden = !(estado.prov || estado.cen);
    caja.innerHTML = [...g].sort((a, b) => a[1][0].provincia_dpa.localeCompare(b[1][0].provincia_dpa, 'es')).map(([k, F]) =>
      `<button type="button" class="np${k === estado.prov ? ' sel' : ''}" data-p="${esc(k)}" aria-pressed="${k === estado.prov}">${esc(titulo(F[0].provincia_dpa))}<span>${F.length}</span></button>` +
      F.sort((a, b) => a.n - b.n).map((c) => `<button type="button" class="nc${c.n === estado.cen ? ' sel' : ''}" data-c="${c.n}" aria-pressed="${c.n === estado.cen}" title="${esc(tit(c))}"><i class="${cls(c)}">${c.n}</i><span><b>${esc(c.ciudad)}</b><small>${esc(c.direccion)}</small></span></button>`).join('')).join('') || '<p class="empty">No hay centros de acopio con ese filtro.</p>';
    caja.scrollTop = y;
    caja.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { map.closePopup(); fijar('prov', b.dataset.p === estado.prov && !estado.cen ? '' : b.dataset.p); }));
    caja.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => elegirCentro(Number(b.dataset.c))));
  }
  // pastel: de todo lo que ingresó, cuánto egresó y cuánto queda en stock
  function pastel(ing, egr, cam = 0, stk, pen = 0) {
    if (REP) { // partes del reporte: entregados, en camino hacia otro centro y en stock
      const F = [['#F4F1FC', 'Entregados', egr], ['#B9A3E3', 'En traslado', cam], ['#8F6BD0', 'Por entregar', pen], ['#6A2FB5', 'En stock', stk]].filter((x) => x[2] > 0), tt = F.reduce((s, x) => s + x[2], 0); if (!tt) return '';
      const pc = (x) => `${(100 * x).toLocaleString('es-EC', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`, pt = (a) => `${(40 * Math.sin(2 * Math.PI * a)).toFixed(2)} ${(-40 * Math.cos(2 * Math.PI * a)).toFixed(2)}`; let a = 0;
      return `<div class="pastel"><svg xmlns="http://www.w3.org/2000/svg" width="92" height="92" viewBox="-42 -42 84 84" role="img" aria-label="${F.map(([, t, v]) => `${t} ${pc(v / tt)}`).join(', ')}">${F.map(([col, t, v]) => { const i = a, q = v / tt; a += q; const e = `fill="${col}" stroke="#6C63C7" stroke-width="1.3"><title>${t}: ${nf.format(v)} (${pc(q)})</title>`;
        return q > 0.99999 ? `<circle r="40" ${e}</circle>` : `<path d="M0 0L${pt(i)}A40 40 0 ${q > 0.5 ? 1 : 0} 1 ${pt(i + q)}Z" stroke-linejoin="round" ${e}</path>`; }).join('')}</svg>` +
        `<div><p>Dónde están los kits</p>${F.map(([col, t, v]) => `<div class="pa-f"><i style="background:${col}"></i><span>${t}</span><b>${pc(v / tt)}</b><small>${nf.format(v)}</small></div>`).join('')}</div></div>`;
    }
    if (!(ing > 0) || egr < 0 || egr > ing) return '';
    const p = egr / ing, pc = (x) => `${(100 * x).toLocaleString('es-EC', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`, G = 2 * Math.PI, pt = (a) => `${(40 * Math.sin(a)).toFixed(2)} ${(-40 * Math.cos(a)).toFixed(2)}`;
    const parte = (a, b, col, t) => (b - a >= 0.99999 ? `<circle r="40" fill="${col}"${SOLO ? ' stroke="#6C63C7" stroke-width="1.3"' : ''}><title>${t}</title></circle>` : b > a ? `<path d="M0 0L${pt(a * G)}A40 40 0 ${b - a > 0.5 ? 1 : 0} 1 ${pt(b * G)}Z" fill="${col}" stroke="${SOLO ? '#6C63C7' : '#fff'}" stroke-width="${SOLO ? 1.3 : 2}" stroke-linejoin="round"><title>${t}</title></path>` : '');
    const F = [[SOLO ? '#F4F1FC' : '#E07B00', 'Egresos', egr, p], [SOLO ? '#6A2FB5' : '#6A4FB3', 'En stock', ing - egr, 1 - p]];
    return `<div class="pastel"><svg xmlns="http://www.w3.org/2000/svg" width="92" height="92" viewBox="-42 -42 84 84" role="img" aria-label="Egresos ${pc(p)}, en stock ${pc(1 - p)}">${parte(0, p, F[0][0], `Egresos: ${nf.format(egr)} (${pc(p)})`)}${parte(p, 1, F[1][0], `En stock: ${nf.format(ing - egr)} (${pc(1 - p)})`)}</svg>` +
      `<div><p>De ${nf.format(ing)} bienes ingresados</p>${F.map(([col, t, v, q]) => `<div class="pa-f"><i style="background:${col}"></i><span>${t}</span><b>${pc(q)}</b><small>${nf.format(v)}</small></div>`).join('')}</div></div>`;
  }
  // totales del país: el reporte da los movimientos de agua y otros bienes solo a nivel nacional
  const nacionalHtml = () => `<p class="sub-n">Totales del país</p><table class="sen-tab"><thead><tr><th></th><th>Kits</th><th>Agua<br>(envases)</th><th>Otros<br>bienes</th></tr></thead><tbody>${RESUMEN.filter((r) => !r.etapa.startsWith('Traslados')).map((r) => `<tr${r.etapa === 'En stock' ? ' class="t"' : ''}><td>${esc(r.etapa)}</td>${['kits', 'agua', 'otros'].map((k) => `<td>${nf.format(Number(r[k]) || 0)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  function pintarBienes(st, nc) {
    const v = new Set(st.map((s) => s.n)), B = BIENES.filter((b) => v.has(b.n)), con = st.filter((s) => s.ingresos || s.egresos || hay(s)).sort((a, b) => b.stock_total - a.stock_total || (b.agua_stock || 0) - (a.agua_stock || 0) || a.n - b.n), np = new Set(con.filter((s) => s.stock_total > 0).map((s) => s.cod_prov)).size, sin = nc - con.length;
    const tabla = con.length > 1 ? `<details class="mas" id="porCentro"${$('porCentro')?.open ? ' open' : ''}><summary>${REP ? 'Ver stock por centro' : 'Ver por centro de acopio'} (${nf.format(con.length)})</summary><div class="caja-t"><table class="sen-tab bie-tab"><thead><tr><th>Centro</th>${NUM.map((x) => `<th>${x[1]}</th>`).join('')}</tr></thead><tbody>` +
      con.map((s) => `<tr data-n="${s.n}" title="${esc(titulo(s.provincia_dpa))}"><td><span class="num">${s.n}</span>${esc(s.centro)}</td>${NUM.map(([k]) => `<td>${nf.format(s[k])}</td>`).join('')}</tr>`).join('') + '</tbody></table></div></details>' : '';
    $('bienes').innerHTML = (np > 1 ? `<p class="bie-res"><b>${nf.format(sumaN(con, 'stock_total'))}</b> ${REP ? 'kits' : 'bienes'} en stock en <b>${np}</b> provincias</p>` : '') + (sumaN(st, 'stock_total') ? notaEst(st.length === STOCK.length) : '') + pastel(sumaN(st, 'ingresos'), sumaN(st, 'egresos'), sumaN(st, 'en_camino'), sumaN(st, 'stock_total'), sumaN(st, 'por_entregar')) + gruposHtml(B) + (REP && RESUMEN.length && st.length === STOCK.length ? nacionalHtml() : '') + tabla +
      (STOCK.length ? `<p class="note">${B.length ? 'Clic en un grupo para ver lo que contiene. ' : ''}${sin > 0 && B.length ? `${nf.format(sin)} centro(s) sin bienes registrados. ` : ''}${REP ? `${hayEst() ? 'Alimentación y aseo se cuentan en kits; el reporte no incluye vestimenta.' : 'Alimentación, aseo y vestimenta se cuentan solo en kits.'} Los traslados entre centros van aparte de lo recibido y lo entregado.` : 'Los ingresos y egresos incluyen los traslados entre centros de acopio.'} Corte: ${corteStock()}.</p>` : '');
    document.querySelectorAll('#bienes [data-n]').forEach((e) => (e.onclick = () => seleccionar(Number(e.dataset.n))));
  }
  function panelCap() {
    const lista = filtrados(), n = (t) => lista.filter((c) => c.tipo === t).length, tr = TRANS.filter(enProvCan);
    const ve = (t) => sumaN(tr.filter((r) => tipo(r) === t), 'operativos');
    const st = stockSel(), sv = (k) => sumaN(st, k);
    kpis([...(REP ? [[sv('stock_total'), conEst('Kits en stock'), '', 'caja'], [sv('ingresos'), conEst('Kits recibidos'), '', 'entra'], [sv('egresos'), 'Kits entregados', '', 'sale'], [sumaN(traslDe(new Set(st.map((s) => s.n))).filter(camino), 'kits_por_recibir'), 'Kits en traslado', '', 'tras'], [sv('agua_stock'), 'Envases de agua en stock', '', 'agua'], [sv('otros_stock'), 'Otros bienes en stock', '', 'cajaOk'], [`${nf.format(st.filter(hay).length)} de ${nf.format(n('Centro de acopio'))}`, 'Centros con stock', '', 'centro']]
      : [[sv('stock_total'), 'Bienes en stock en centros de acopio', '', 'caja'], [st.filter((s) => s.stock_total > 0).length, 'Centros de acopio con stock', 'k2', 'cajaOk'], [sv('ingresos'), 'Ingresos de bienes', 'k6', 'entra'], [sv('egresos'), 'Egresos de bienes', 'k6', 'sale'], [n('Centro de acopio'), 'Centros de acopio', '', 'centro']]), ...(incluye('Dirección provincial') ? [[n('Dirección provincial'), 'Direcciones provinciales', 'k2', 'oficina']] : []), ...(incluye('Bodega') ? [[n('Bodega'), 'Bodegas', 'k6', 'bodega']] : []),
      ...(VER_TRANSPORTE ? [[ve('camioneta'), 'Camionetas operativas', 'k3'], [ve('camion'), 'Camiones operativos', 'k3 k5'], [ve('furgoneta'), 'Furgonetas operativas', 'k6']] : [])]);
    pintarNombres(); pintarDetalle(); pintarBienes(st, n('Centro de acopio')); if (VER_TRANSPORTE) pintarTransporte(tr);
    const porCanton = !!estado.prov, base = CAP.filter((c) => incluye(c.tipo) && enProv(c)), nom = new Map(), m = new Map();
    base.forEach((c) => { const k = porCanton ? c.cod_canton : c.cod_prov; nom.set(k, titulo(porCanton ? c.canton_dpa : c.provincia_dpa)); m.set(k, (m.get(k) || 0) + 1); });
    $('titBarras').textContent = `${tiposVer() === 'centros de acopio' ? 'Centros de acopio' : 'Puntos'} por ${porCanton ? 'cantón' : 'provincia'}`;
    $('titLista').textContent = tiposVer() === 'centros de acopio' ? 'Listado de centros de acopio' : 'Listado de puntos';
    $('totBarras').textContent = `Total: ${nf.format(base.length)}`;
    $('barras').innerHTML = barras([...m].sort((a, b) => b[1] - a[1] || nom.get(a[0]).localeCompare(nom.get(b[0]), 'es')).map(([k, v]) => [k, nom.get(k), v, '#454193']), porCanton ? estado.can : estado.prov) +
      (tiposVer() === 'centros de acopio' ? '' : `<p class="note">Suma ${tiposVer()}.</p>`);
    document.querySelectorAll('#barras .bar').forEach((b) => (b.onclick = () => { const a = porCanton ? 'can' : 'prov'; fijar(a, b.dataset.k === estado[a] ? '' : b.dataset.k); }));
    $('totLista').textContent = `Total: ${nf.format(lista.length)}`;
    const cl = { Bodega: 'pt-par', 'Dirección provincial': 'pt-ent' }, clase = (c) => cl[c.tipo] || (conStock(c) ? 'pt-stock' : 'pt-sin');
    $('lista').innerHTML = lista.length ? lista.map((c) => `<div class="it" data-id="${esc(c.id)}"><b><span class="pt ${clase(c)}" style="display:inline-block;width:10px;height:10px;margin-right:6px"></span>${c.n ? `${c.n}. ` : ''}${esc(c.nombre)}</b>` +
      `<small>${esc(c.direccion)}${c.horario ? `<br>${esc(c.dias_atencion)} · ${esc(c.horario)}` : ''}</small></div>`).join('') : '<p class="empty">No hay puntos con ese filtro.</p>';
    marcarLista();
    document.querySelectorAll('#lista .it').forEach((e) => (e.onclick = () => { const c = CAP.find((x) => x.id === e.dataset.id); if (c.tipo === 'Centro de acopio') seleccionar(c.n); else abrirPunto(c.id); }));
  }

  // ---------------- 2. asistencia humanitaria entregada: personas damnificadas y afectadas (SitRep SNGR) y entregas efectivas ----------------
  const COL_DAM = '#B3261E', COL_AFE = '#F0A35C', COL_ENTR = '#1B7FB8';
  const DEM_TXT = { impactadas: 'Personas damnificadas y afectadas', damnificadas: 'Personas damnificadas', afectadas: 'Personas afectadas' };
  const entrSel = () => { const pol = poligonoSel(); return ENTR.filter((x) => enProvCan(x) && (!estado.par || x.cod_parroquia === pol)); };
  function panelDem() {
    const r = DEMANDA.filter(enProv), s = (k) => sumaN(r, k), e = entrSel();
    const K = [[sumaN(e, 'kits'), 'Kits entregados', 'celeste'], [sumaN(e, 'familias'), 'Familias atendidas', 'celeste']];
    if (estado.can) kpis([...K, [e.length, 'Entregas registradas', 'k6']]); // el SitRep llega solo hasta provincia
    else {
      const L = [[s('damnificadas'), 'Personas damnificadas', 'rojo'], [s('afectadas'), 'Personas afectadas', 'tomate'], ...K, [s('familias_damnificadas'), 'Familias damnificadas', 'k3'],
        [s('familias_afectadas'), 'Familias afectadas', 'k3 k5'], [s('eventos'), 'Eventos adversos'], [s('fallecidas'), 'Personas fallecidas', 'k6']];
      if (!estado.prov) L.push([DEMANDA.filter((d) => +d.familias_damnificadas && !ENTR.some((x) => x.cod_prov === d.cod_prov)).length, 'Provincias con familias damnificadas y sin entregas registradas', 'rojo']);
      kpis(L);
    }
    const v = estado.dem, junto = v === 'impactadas';
    $('titDem').textContent = `${DEM_TXT[v]} por provincia`;
    const ord = [...DEMANDA].sort((a, b) => b[v] - a[v] || a.provincia_dpa.localeCompare(b.provincia_dpa, 'es')), max = Math.max(...ord.map((x) => +x[v]), 1);
    $('barDem').innerHTML = ord.map((x) => { const nom = esc(titulo(x.provincia_dpa)), op = !estado.prov || x.cod_prov === estado.prov ? 1 : 0.35, seg = (k, c) => `<span class="fl" style="width:${(100 * x[k]) / max}%;background:${c};opacity:${op}"></span>`;
      return `<div class="bar${x.cod_prov === estado.prov ? ' sel' : ''}" data-k="${x.cod_prov}" title="${nom}: ${nf.format(+x.damnificadas)} damnificadas y ${nf.format(+x.afectadas)} afectadas"><span class="lb">${nom}</span><span class="tr dos">${v !== 'afectadas' ? seg('damnificadas', COL_DAM) : ''}${v !== 'damnificadas' ? seg('afectadas', COL_AFE) : ''}</span><span class="vl">${nf.format(+x[v])}</span></div>`; }).join('') +
      (junto ? `<p class="ley-sem"><span><i class="sem" style="background:${COL_DAM}"></i>Damnificadas</span><span><i class="sem" style="background:${COL_AFE}"></i>Afectadas</span></p>` : '') +
      `<p class="note">SNGR, SitRep n.º ${esc(DEMANDA[0]?.sitrep)} · corte ${fecha(DEMANDA[0]?.fecha_corte)}, ${esc(DEMANDA[0]?.hora_corte)}</p>`;
    const c = ['eventos', 'damnificadas', 'afectadas', 'viviendas_afectadas'];
    $('tabDem').innerHTML = '<table class="tabla"><thead><tr><th>Provincia</th><th>Eventos</th><th>Damnifi-<br>cadas</th><th>Afectadas</th><th>Viviendas afectadas</th></tr></thead><tbody>' +
      ord.map((x) => `<tr data-k="${x.cod_prov}" class="${x.cod_prov === estado.prov ? 'sel' : ''}"><td>${esc(titulo(x.provincia_dpa))}</td>${c.map((k) => `<td>${nf.format(+x[k])}</td>`).join('')}</tr>`).join('') +
      `<tr class="t"><td>Nacional</td>${c.map((k) => `<td>${nf.format(sumaN(DEMANDA, k))}</td>`).join('')}</tr></tbody></table>`;
    clicProv('#barDem'); clicProv('#tabDem');
    panelEntr(e);
  }

  // ---------------- 3. disponibilidad: stock comprometido ----------------
  const compFiltro = () => COMP.filter((r) => !estado.grupo || r.grupo === estado.grupo);
  function panelComp() {
    const pol = poligonoSel(), r = COMP.filter((x) => enProvCan(x) && (!estado.par || x.cod_parroquia === pol));
    const kits = sumaN(r.filter((x) => x.unidad === 'kits'), 'cantidad'), tot = sumaN(r, 'cantidad');
    kpis([[kits, 'Kits comprometidos'], [tot - kits, 'Otros artículos (unidades)', 'k2'], [new Set(r.map((x) => x.cod_canton)).size, 'Cantones de destino', 'k3'], [new Set(r.map((x) => x.cod_parroquia)).size, 'Parroquias de destino', 'k3 k5']]);
    const g = [...sumarPor(r, (x) => `${x.grupo}|${x.producto}|${x.unidad}`)].sort((a, b) => b[1] - a[1]);
    $('compGrupo').innerHTML = g.length ? '<table class="tabla izq2"><thead><tr><th>Grupo</th><th>Producto</th><th>Cantidad</th></tr></thead><tbody>' +
      g.map(([k, n]) => { const [gr, p, u] = k.split('|'); return `<tr><td>${esc(gr)}</td><td>${esc(p)}</td><td>${nf.format(n)} ${esc(u)}</td></tr>`; }).join('') + '</tbody></table>' +
      `<p class="note">Entrega planificada: ${fecha(COMP[0].fecha_planificada)}</p>` : '<p class="empty">Sin stock comprometido en este territorio.</p>';
    const niv = estado.can ? 'par' : estado.prov ? 'can' : 'prov', ck = { prov: 'cod_prov', can: 'cod_canton', par: 'cod_parroquia' }[niv], cn = { prov: 'provincia_dpa', can: 'canton_dpa', par: 'parroquia_dpa' }[niv];
    const rt = r.filter((x) => !estado.grupo || x.grupo === estado.grupo), nom = new Map(rt.map((x) => [x[ck], titulo(x[cn])]));
    $('titComp').textContent = `${estado.grupo || 'Todos los grupos'} por ${{ prov: 'provincia', can: 'cantón', par: 'parroquia' }[niv]}`;
    $('compTerr').innerHTML = rt.length ? barras([...sumarPor(rt, (x) => x[ck])].sort((a, b) => b[1] - a[1]).map(([k, v]) => [niv === 'par' ? '' : k, nom.get(k), v, '#6A4FB3'])) : '<p class="empty">Sin stock comprometido en este territorio.</p>';
    document.querySelectorAll('#compTerr [data-k]').forEach((b) => (b.onclick = () => fijar(niv, b.dataset.k)));
  }
  // ---------------- 3. disponibilidad: SENAE ----------------
  function panelSenae() {
    const s = (t) => SENAE.filter((r) => enProv(r) && (!t || r.transporte === t)).reduce((a, r) => a + (Number(r.cantidad) || 0), 0);
    kpis([[s(), 'Cantidad registrada'], [RUTAS.filter(enProv).length, 'Despachos FedEx programados', 'k2']]);
    pintarSenae();
  }
  // ---------------- 3. disponibilidad: stock disponible ----------------
  function panelDisp() {
    const r = DISP.filter(enProv), ord = [...DISP].sort((a, b) => b.disponibles - a.disponibles || a.provincia_dpa.localeCompare(b.provincia_dpa, 'es'));
    const L = [[sumaN(r, 'disponibles'), 'Kits disponibles']];
    if (!estado.prov) L.push([r.filter((x) => +x.disponibles > 0).length, 'Provincias con stock', 'k2'], [r.filter((x) => !+x.disponibles).length, 'Provincias sin stock', 'rojo']);
    kpis(L);
    $('barDisp').innerHTML = barras(ord.map((x) => [x.cod_prov, titulo(x.provincia_dpa), Number(x.disponibles), '#1B7A8C']), estado.prov) + `<p class="note">Corte ${fecha(DISP[0]?.fecha_corte)}, ${esc(DISP[0]?.hora_corte)} · información referencial reportada desde territorio</p>`;
    clicProv('#barDisp');
  }

  // ---------------- 4. brechas y alertas estratégicas ----------------
  const ALERTA = { baja: { txt: 'Necesita adquirir kits', color: '#E04A55' }, alta: { txt: 'Necesita redistribución', color: '#B57EDC' }, ok: { txt: 'Stock suficiente', color: '#45AD6F' } };
  const SEM = [{ txt: 'Déficit crítico', det: 'menos de 50 %', color: '#E04A55' }, { txt: 'Déficit parcial', det: '50 % a menos de 100 %', color: '#F48B34' },
    { txt: 'Disponibilidad suficiente', get det() { return `100 %, hasta ${nf.format(MAX_KITS)} kits`; }, color: '#45AD6F' }, { txt: 'Para redistribución', get det() { return `100 % y más de ${nf.format(MAX_KITS)} kits`; }, color: '#B57EDC' }];
  const pct = (v) => `${nf.format(Math.floor(v))} %`; // hacia abajo: nunca muestra 100 % si falta stock
  const SIN_DEM = { txt: 'Sin familias damnificadas', color: 'transparent' };
  // las alertas usan siempre el mínimo y el umbral de redistribución; la cobertura puede calcularse con las familias damnificadas
  const reqFam = () => estado.mod === 'bre' && estado.bre === 'cobertura' && estado.req === 'fam';
  const brechas = (fam = reqFam()) => DISP.map((r) => {
    const disp = Number(r.disponibles) || 0, req = fam ? Number(DEMANDA.find((d) => d.cod_prov === r.cod_prov)?.familias_damnificadas) || 0 : MIN_KITS;
    const cob = req ? Math.min(100, (100 * disp) / req) : 100;
    return { cod_prov: r.cod_prov, provincia_dpa: r.provincia_dpa, disp, req, cob, falta: Math.max(0, req - disp), exced: Math.max(0, disp - MAX_KITS),
      sem: !req ? SIN_DEM : SEM[cob < 50 ? 0 : cob < 100 ? 1 : disp > MAX_KITS ? 3 : 2], alerta: disp < MIN_KITS ? ALERTA.baja : disp > MAX_KITS ? ALERTA.alta : ALERTA.ok };
  });
  function panelBre() {
    const T = brechas(), r = T.filter(enProv), al = estado.bre === 'alertas', fam = reqFam(), de = (a) => r.filter((x) => x.alerta === a), s = (L, k) => L.reduce((a, x) => a + x[k], 0), cs = (i) => r.filter((x) => x.sem === SEM[i]).length;
    if (estado.prov && r[0]) kpis([[r[0].disp, 'Kits disponibles'], [r[0].req, fam ? 'Kits requeridos (familias damnificadas)' : 'Kits requeridos (mínimo)', 'k2'], [r[0].req ? pct(r[0].cob) : '–', 'Cobertura potencial', 'k6'], [r[0].falta, 'Kits que faltan', 'rojo']]);
    else if (al) kpis([[de(ALERTA.baja).length, 'Provincias que necesitan adquirir kits', 'rojo'], [de(ALERTA.ok).length, 'Provincias con stock suficiente', 'verde'], [de(ALERTA.alta).length, 'Provincias que necesitan redistribución', 'morado'], [s(r, 'falta'), 'Kits que faltan para el mínimo', 'k6'], [s(r, 'exced'), `Kits sobre ${nf.format(MAX_KITS)} por provincia`, 'k6']]);
    else kpis([[cs(0), 'Provincias en déficit crítico', 'rojo'], [cs(1), 'Provincias en déficit parcial', 'tomate'], [cs(2), 'Provincias con disponibilidad suficiente', 'verde'], [cs(3), 'Provincias para redistribución', 'morado'], [s(r, 'falta'), 'Kits que faltan en total', 'k6']]);
    const ord = [...T].sort((a, b) => (a.sem === SIN_DEM) - (b.sem === SIN_DEM) || a.cob - b.cob || b.falta - a.falta || a.disp - b.disp || a.provincia_dpa.localeCompare(b.provincia_dpa, 'es'));
    $('tabBre').innerHTML = '<table class="tabla"><thead><tr><th>Provincia</th><th>Kits requeridos</th><th>Disponibles</th><th>Cobertura potencial</th></tr></thead><tbody>' +
      ord.map((x) => `<tr data-k="${x.cod_prov}" class="${x.cod_prov === estado.prov ? 'sel' : ''}" title="${esc(x.sem.txt)}"><td>${esc(titulo(x.provincia_dpa))}</td><td>${nf.format(x.req)}</td><td>${nf.format(x.disp)}</td><td><span class="sem" style="background:${x.sem.color}"></span>${x.req ? pct(x.cob) : '–'}</td></tr>`).join('') +
      `</tbody></table><p class="ley-sem">${[...SEM, ...(fam ? [SIN_DEM] : [])].map((x) => `<span><i class="sem" style="background:${x.color}"></i>${x.txt}</span>`).join('')}</p>` +
      `<p class="note">Requeridos: ${fam ? `1 kit por familia damnificada (SitRep n.º ${esc(DEMANDA[0]?.sitrep)})` : `mínimo referencial de ${MIN_KITS} kits por provincia`}. Stock al ${fecha(DISP[0]?.fecha_corte)}, ${esc(DISP[0]?.hora_corte)}.</p>`;
    const G = (L, a, tit, det, val) => `<div class="al-g"><h4><span class="sem" style="background:${a.color}"></span>${tit}</h4><p>${det}</p>${L.length ? barras(L.map((x) => [x.cod_prov, titulo(x.provincia_dpa), val(x), x.sem.color]), estado.prov) : ''}</div>`;
    $('titBre').textContent = al ? 'Alertas de stock' : 'Kits que faltan';
    $('barBre').innerHTML = al ? G(T.filter((x) => x.alerta === ALERTA.baja).sort((a, b) => b.falta - a.falta), ALERTA.baja, ALERTA.baja.txt, `Menos de ${MIN_KITS} kits. La barra muestra los kits que faltan para el mínimo.`, (x) => x.falta) +
      G(T.filter((x) => x.alerta === ALERTA.alta).sort((a, b) => b.disp - a.disp), ALERTA.alta, ALERTA.alta.txt, `Más de ${nf.format(MAX_KITS)} kits. La barra muestra los kits disponibles.`, (x) => x.disp) +
      G(T.filter((x) => x.alerta === ALERTA.ok).sort((a, b) => b.disp - a.disp), ALERTA.ok, ALERTA.ok.txt, `De ${MIN_KITS} a ${nf.format(MAX_KITS)} kits. La barra muestra los kits disponibles.`, (x) => x.disp)
      : barras(T.filter((x) => x.falta).sort((a, b) => b.falta - a.falta).map((x) => [x.cod_prov, titulo(x.provincia_dpa), x.falta, x.sem.color]), estado.prov) + '<p class="note">Kits requeridos menos kits disponibles.</p>';
    clicProv('#tabBre'); clicProv('#barBre');
  }

  // ---------------- 2. asistencia humanitaria entregada: entregas efectivas ----------------
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function panelEntr(r) {
    const vacio = '<p class="empty">Sin entregas registradas en este territorio.</p>';
    const niv = estado.can ? 'par' : estado.prov ? 'can' : 'prov', ck = { prov: 'cod_prov', can: 'cod_canton', par: 'parroquia_dpa' }[niv], cn = { prov: 'provincia_dpa', can: 'canton_dpa', par: 'parroquia_dpa' }[niv];
    const nom = new Map(r.map((x) => [x[ck], x[cn].startsWith('Sin ') ? x[cn] : titulo(x[cn])]));
    $('titEntr').textContent = `Kits entregados por ${{ prov: 'provincia', can: 'cantón', par: 'parroquia' }[niv]}`;
    $('barEntr').innerHTML = r.length ? barras([...sumarPor(r, (x) => x[ck], 'kits')].sort((a, b) => b[1] - a[1]).map(([k, v]) => [niv === 'par' ? '' : k, nom.get(k), v, COL_ENTR])) + `<p class="note">${nf.format(r.length)} entrega(s) registrada(s) en ${nf.format(new Set(r.map((x) => x.cod_canton)).size)} cantón(es).</p>` : vacio;
    document.querySelectorAll('#barEntr [data-k]').forEach((b) => (b.onclick = () => fijar(niv, b.dataset.k)));
    const nMes = (m) => { const x = MESES[+m.slice(5) - 1]; return `${x[0].toUpperCase()}${x.slice(1)}`; };
    $('barMes').innerHTML = r.length ? barras([...sumarPor(r, (x) => x.fecha.slice(0, 7), 'kits')].sort((a, b) => a[0].localeCompare(b[0])).map(([m, v]) => ['', nMes(m), v, COL_ENTR])) +
      `<p class="note">Del ${fecha([...ENTR].map((x) => x.fecha).sort()[0])} al ${fecha([...ENTR].map((x) => x.fecha).sort().pop())}; diciembre es parcial.</p>` : vacio;
    const g = new Map(); r.forEach((x) => { const k = `${x.origen}|${x.tipo}`, e = g.get(k) || [0, 0]; e[0] += +x.kits; e[1] += +x.familias; g.set(k, e); });
    $('tabTipo').innerHTML = r.length ? '<table class="tabla izq2"><thead><tr><th>Origen</th><th>Tipo</th><th>Cantidad</th><th>Familias</th></tr></thead><tbody>' + [...g].sort((a, b) => b[1][0] - a[1][0])
      .map(([k, e]) => `<tr><td>${esc(k.split('|')[0])}</td><td>${esc(k.split('|')[1])}</td><td>${nf.format(e[0])}</td><td>${nf.format(e[1])}</td></tr>`).join('') + '</tbody></table>' : vacio;
    const T = DEMANDA.map((d) => { const e = ENTR.filter((x) => x.cod_prov === d.cod_prov); return { k: d.cod_prov, nom: titulo(d.provincia_dpa), dam: +d.familias_damnificadas, fam: sumaN(e, 'familias'), kits: sumaN(e, 'kits'), n: e.length }; }).sort((a, b) => b.dam - a.dam || a.nom.localeCompare(b.nom, 'es'));
    $('tabPend').innerHTML = '<table class="tabla"><thead><tr><th>Provincia</th><th>Familias damnificadas</th><th>Familias atendidas</th><th>Kits entregados</th></tr></thead><tbody>' +
      T.map((x) => `<tr data-k="${x.k}" class="${x.k === estado.prov ? 'sel' : ''}"><td>${esc(x.nom)}</td><td>${nf.format(x.dam)}</td>${x.n ? `<td>${nf.format(x.fam)}</td><td>${nf.format(x.kits)}</td>` : `<td colspan="2" class="${x.dam ? 'sin' : ''}">Sin entregas registradas</td>`}</tr>`).join('') +
      `<tr class="t"><td>Nacional</td><td>${nf.format(sumaN(DEMANDA, 'familias_damnificadas'))}</td><td>${nf.format(sumaN(ENTR, 'familias'))}</td><td>${nf.format(sumaN(ENTR, 'kits'))}</td></tr></tbody></table>` +
      `<p class="note">Damnificadas: SitRep n.º ${esc(DEMANDA[0]?.sitrep)}. Las atendidas suman los registros y pueden incluir familias afectadas o atendidas más de una vez.</p>`;
    clicProv('#tabPend');
    const d = r.map((x) => +x.dias_registro).sort((a, b) => a - b), n = d.length, med = n ? (n % 2 ? d[(n - 1) / 2] : (d[n / 2 - 1] + d[n / 2]) / 2) : 0, tr = [['Hasta 2 días', (x) => x <= 2], ['3 a 7 días', (x) => x > 2 && x <= 7], ['8 a 30 días', (x) => x > 7 && x <= 30], ['Más de 30 días', (x) => x > 30]];
    $('trazab').innerHTML = n ? barras(tr.map(([t, f]) => ['', t, d.filter(f).length, '#6A4FB3'])) + `<p class="note">Número de entregas según los días que pasaron entre la entrega y su registro en el sistema. Mediana: ${nf.format(med)} día(s).</p>` : vacio;
  }
  // ---------------- 5. movilización y distribución: despachos programados ----------------
  // estado según las fechas programadas y el día de consulta: la fuente aún no trae la confirmación de llegada
  function estadoDesp(r) {
    const h = new Date(), hoy = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`;
    return hoy < r.fecha_partida ? { txt: 'Por salir', color: '#B9B5E0' } : hoy <= r.fecha_entrega ? { txt: 'En ruta según lo programado', color: '#E0A800' } : { txt: 'Llegada por confirmar', color: '#454193' };
  }
  function panelDesp() {
    const r = RUTAS.filter(enProv).sort((a, b) => a.fecha_partida.localeCompare(b.fecha_partida) || a.fecha_entrega.localeCompare(b.fecha_entrega) || nomPunto(a.entrega).localeCompare(nomPunto(b.entrega), 'es'));
    const kg = sumaN(r, 'peso_kg'), m3 = sumaN(r, 'volumen_m3');
    kpis([[r.length, 'Despachos programados'], [new Set(r.map((x) => x.entrega)).size, 'Direcciones provinciales de destino', 'k2'], [`${nf.format(Math.round(kg))} kg`, 'Peso de la carga', 'k3'], [`${nf.format(Math.round(m3))} m³`, 'Volumen de la carga', 'k3 k5']]);
    $('totDesp').textContent = `Total: ${r.length}`;
    $('tabDesp').innerHTML = r.length ? '<table class="tabla"><thead><tr><th>Destino</th><th>Sale</th><th>Llega</th><th>Estado</th></tr></thead><tbody>' +
      r.map((x) => { const e = estadoDesp(x); return `<tr data-p="${esc(x.entrega)}" style="cursor:pointer" title="Ver sus rutas en el mapa"><td>${esc(nomPunto(x.entrega))}<small>desde ${esc(nomPunto(x.partida))} · ${esc(x.vehiculo)}</small></td><td>${fCorta(x.fecha_partida)}</td><td>${fCorta(x.fecha_entrega)}</td><td><span class="sem" style="background:${e.color}"></span>${e.txt}</td></tr>`; }).join('') +
      '</tbody></table><p class="note">El estado se calcula con las fechas programadas; la llegada real aún no se registra.</p>' : '<p class="empty">Sin despachos programados para esta provincia.</p>';
    document.querySelectorAll('#tabDesp [data-p]').forEach((t) => (t.onclick = () => abrirPunto(t.dataset.p)));
  }

  // ---------------- coropletas ----------------
  // todas las coropletas: 0 transparente y tres categorías [mínimo, texto]; el valor toma la última cuyo mínimo alcanza
  const RAMPA = { impactadas: ['#F4A79D', '#D64B3C', '#7F1710'], damnificadas: ['#F4A79D', '#D64B3C', '#7F1710'], afectadas: ['#FBC081', '#E87F1E', '#8A4204'], comp: ['#BBA9E4', '#7C5FC2', '#3B2478'], disp: ['#90CDD5', '#2E8E9E', '#0B4A57'], cap: ['#D3CEF2', '#A297E0', '#6A5CC0'] };
  const CORTES = { cap: () => [[1, '1 – 100'], [101, '101 – 1.000'], [1001, 'Más de 1.000']], dem: () => [[1, '1 – 1.000'], [1001, '1.001 – 15.000'], [15001, 'Más de 15.000']], comp: () => [[1, '1 – 20'], [21, '21 – 50'], [51, 'Más de 50']],
    disp: () => [[1, `1 – ${nf.format(MIN_KITS - 1)}`], [MIN_KITS, `${nf.format(MIN_KITS)} – ${nf.format(MAX_KITS)}`], [MAX_KITS + 1, `Más de ${nf.format(MAX_KITS)}`]] };
  // mapa de centros de acopio (un módulo): amarillo a marrón, blanco sin stock y cortes naturales de Jenks
  const RAMPA_CEN = ['#FFEC9E', '#EE9A3A', '#7A1F12'];
  function jenks(datos, k) { // máximo de cada clase, con la menor variación posible dentro de las clases (Fisher-Jenks)
    const v = [...datos].sort((a, b) => a - b), n = v.length; k = Math.min(k, new Set(v).size); if (!k) return [];
    const S = [0], Q = [0]; v.forEach((x, i) => { S.push(S[i] + x); Q.push(Q[i] + x * x); });
    const sse = (i, j) => Q[j] - Q[i] - (S[j] - S[i]) ** 2 / (j - i); // valores i … j-1
    const C = [Array(n + 1).fill(Infinity)], D = [[]]; C[0][0] = 0;
    for (let c = 1; c <= k; c++) { C.push(Array(n + 1).fill(Infinity)); D.push([]); for (let j = c; j <= n; j++) for (let i = c - 1; i < j; i++) { const t = C[c - 1][i] + sse(i, j); if (t < C[c][j]) { C[c][j] = t; D[c][j] = i; } } }
    const out = []; for (let c = k, j = n; c > 0; j = D[c][j], c--) out.unshift(v[j - 1]);
    return [...new Set(out)];
  }
  function coroSpec() {
    const v = vista(), clas = (f, r, cero = '0') => { const c = f(); return { clases: [{ txt: cero, color: 'transparent' }, ...c.map(([, txt], i) => ({ txt, color: r[i] }))], color: (x) => (x > 0 ? r[c.reduce((a, [m], i) => (x >= m ? i : a), 0)] : 'transparent') }; };
    const prov = (L, k) => new Map(L.map((r) => [r.cod_prov, Number(r[k])]));
    if (v === 'cap') { // stock de los centros de acopio: provincia y, con el filtro, cantón o parroquia
      if (!$('cCoro').checked) return null;
      const [niv, campo, ck, feats] = estado.can ? ['parroquia', 'DPA_PARROQ', 'cod_poligono', DPA.par.features.filter((f) => f.properties.DPA_CANTON === estado.can)]
        : estado.prov ? ['cantón', 'DPA_CANTON', 'cod_canton', DPA.can.features.filter((f) => f.properties.DPA_PROVIN === estado.prov)] : ['provincia', 'DPA_PROVIN', 'cod_prov', DPA.prov.features];
      if (SOLO) { // cortes con todos los territorios del mismo nivel: el color significa lo mismo en cualquier provincia
        const tot = sumarPor(STOCK, (r) => r[ck], 'stock_total'), max = jenks([...tot.values()].filter((x) => x > 0), RAMPA_CEN.length), col = RAMPA_CEN;
        return { titulo: `${REP ? 'Kits en stock' : 'Stock total'} por ${niv}${conEst('')}`, campo, feats, val: new Map(feats.map((f) => [f.properties[campo], tot.get(f.properties[campo]) || 0])), color: (x) => (x > 0 ? col[max.findIndex((m) => x <= m)] : '#FFFFFF'),
          clases: [{ txt: REP ? 'Sin kits' : 'Sin stock', color: '#FFFFFF' }, ...max.map((m, i) => { const a = i ? max[i - 1] + 1 : 1; return { txt: a === m ? nf.format(m) : `${nf.format(a)} – ${nf.format(m)}`, color: col[i] }; })] };
      }
      return { titulo: `Stock total por ${niv}`, campo, feats, val: sumarPor(STOCK, (r) => r[ck], 'stock_total'), ...clas(CORTES.cap, RAMPA.cap, 'Sin stock') };
    }
    if (v === 'dem') return { titulo: DEM_TXT[estado.dem], campo: 'DPA_PROVIN', feats: DPA.prov.features, val: prov(DEMANDA, estado.dem), ...clas(CORTES.dem, RAMPA[estado.dem]) };
    if (v === 'disp') return { titulo: 'Stock disponible (kits)', campo: 'DPA_PROVIN', feats: DPA.prov.features, val: prov(DISP, 'disponibles'), ...clas(CORTES.disp, RAMPA.disp) };
    if (v === 'comp') {
      const [campo, ck, feats] = estado.can ? ['DPA_PARROQ', 'cod_parroquia', DPA.par.features.filter((f) => f.properties.DPA_CANTON === estado.can)]
        : estado.prov ? ['DPA_CANTON', 'cod_canton', DPA.can.features.filter((f) => f.properties.DPA_PROVIN === estado.prov)] : ['DPA_PROVIN', 'cod_prov', DPA.prov.features];
      return { titulo: `Stock comprometido · ${estado.grupo || 'todos los grupos'}`, campo, feats, val: sumarPor(compFiltro(), (r) => r[ck]), ...clas(CORTES.comp, RAMPA.comp) };
    }
    if (v === 'bre') {
      const al = estado.bre === 'alertas', m = new Map(brechas().map((x) => [x.cod_prov, x.sem.color])), mitad = Math.ceil(MIN_KITS / 2); // mismo semáforo en los dos mapas y en los cuadros
      return { titulo: al ? 'Alertas de stock' : `Cobertura potencial · ${reqFam() ? '1 kit por familia damnificada' : `mínimo de ${MIN_KITS} kits`}`, campo: 'DPA_PROVIN', feats: DPA.prov.features, val: m, color: (c) => c,
        clases: al ? [{ txt: `Necesita adquirir: menos de ${mitad} kits`, color: SEM[0].color }, { txt: `Necesita adquirir: ${mitad} a ${MIN_KITS - 1} kits`, color: SEM[1].color }, { txt: `Stock suficiente: ${MIN_KITS} a ${nf.format(MAX_KITS)} kits`, color: SEM[2].color }, { txt: `Necesita redistribución: más de ${nf.format(MAX_KITS)} kits`, color: SEM[3].color }]
          : [...SEM, ...(reqFam() ? [SIN_DEM] : [])].map((x) => ({ txt: x.det ? `${x.txt} (${x.det})` : x.txt, color: x.color })) };
    }
    return null;
  }
  let capaCoro, rendCoro;
  // en capacidad institucional se aclara al acercarse, para que se vean las calles
  const opCoro = () => { const z = map.getZoom(); return vista() !== 'cap' ? 0.85 : z >= 13 ? 0.12 : z >= 11 ? 0.35 : SOLO ? 0.85 : 0.7; };
  function pintarCoro() {
    if (capaCoro) { map.removeLayer(capaCoro); capaCoro = null; }
    const e = coroSpec(); if (!e) return;
    rendCoro ||= L.svg({ pane: 'coro' });
    capaCoro = L.geoJSON({ type: 'FeatureCollection', features: e.feats.filter((f) => e.val.has(f.properties[e.campo])) }, { pane: 'coro', renderer: rendCoro, interactive: false,
      style: (f) => ({ stroke: true, color: '#fff', weight: 0.8, fillColor: e.color(e.val.get(f.properties[e.campo])), fillOpacity: opCoro() }) }).addTo(map);
  }

  // ---------------- esferas de entregas efectivas (área proporcional a los kits) ----------------
  // centro del polígono más grande del territorio (centroide de área)
  function centroide(f) {
    if (f._centro) return f._centro;
    const G = f.geometry; let mejor = [0, 0, 0];
    (G.type === 'Polygon' ? [G.coordinates] : G.coordinates).forEach(([a]) => {
      let s = 0, x = 0, y = 0;
      for (let i = 0, j = a.length - 1; i < a.length; j = i++) { const t = a[j][0] * a[i][1] - a[i][0] * a[j][1]; s += t; x += (a[j][0] + a[i][0]) * t; y += (a[j][1] + a[i][1]) * t; }
      if (Math.abs(s) > mejor[0]) mejor = [Math.abs(s), y / (3 * s), x / (3 * s)];
    });
    return (f._centro = [mejor[1], mejor[2]]);
  }
  let capaEntr, escEntr = null; // escEntr: escala vigente para la leyenda
  function pintarEntregas() {
    capaEntr ||= L.layerGroup().addTo(map); capaEntr.clearLayers(); escEntr = null;
    if (vista() !== 'dem' || !$('cEntr').checked) return;
    const [niv, campo, ck, feats] = estado.can ? ['par', 'DPA_PARROQ', 'cod_parroquia', DPA.par.features] : estado.prov ? ['can', 'DPA_CANTON', 'cod_canton', DPA.can.features] : ['prov', 'DPA_PROVIN', 'cod_prov', DPA.prov.features];
    const r = entrSel(), val = sumarPor(r, (x) => x[ck], 'kits'), fam = sumarPor(r, (x) => x[ck], 'familias');
    const L1 = feats.filter((f) => val.get(f.properties[campo]) > 0).map((f) => ({ f, k: f.properties[campo], v: val.get(f.properties[campo]) })).sort((a, b) => b.v - a.v);
    if (!L1.length) return;
    const max = L1[0].v, rMax = innerWidth < 760 ? 14 : 24, radio = (v) => Math.max(rMax / 5, rMax * Math.sqrt(v / max)), red = (x) => { const p = 10 ** Math.floor(Math.log10(x)); return Math.floor(x / p) * p; };
    escEntr = { radio, ref: [...new Set([max, max / 4, max / 20].filter((x) => x >= 1).map(red))] };
    rendPuntos ||= L.svg({ pane: 'puntos' });
    L1.forEach(({ f, k, v }) => {
      const p = f.properties;
      L.circleMarker(centroide(f), { pane: 'puntos', renderer: rendPuntos, radius: radio(v), color: '#fff', weight: 1.5, opacity: 1, fillColor: 'url(#esfera)', fillOpacity: 0.95, bubblingMouseEvents: false })
        .bindTooltip(`<b>${esc(titulo(p.DPA_DESPAR || p.DPA_DESCAN || p.DPA_DESPRO))}</b><br><b>${nf.format(v)} kits entregados</b><br>${nf.format(fam.get(k))} familias atendidas${niv === 'par' ? '' : '<br><i>clic para filtrar</i>'}`, { className: 'tt', direction: 'top', offset: [0, -4] })
        .on('click', () => niv !== 'par' && fijar(niv, k)).addTo(capaEntr);
    });
    // degradado dentro del mismo SVG para que salga también en el mapa descargado
    if (!rendPuntos._container.querySelector('#esfera')) rendPuntos._container.insertAdjacentHTML('afterbegin', '<defs><radialGradient id="esfera" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#A9DDF7"/><stop offset=".45" stop-color="#2F97D0"/><stop offset="1" stop-color="#0F5A88"/></radialGradient></defs>');
  }

  // ---------------- transporte: disponibles, operativos y no operativos ----------------
  const fecha = (s) => (s ? s.split('-').reverse().join('/') : '');
  function pintarTransporte(tr) {
    const corte = fecha(TRANS[0]?.fecha_corte);
    if (!tr.length) {
      $('transporte').innerHTML = `<p class="porlevantar" style="margin:0">Transporte: sin reporte para este territorio${corte ? ` (corte ${corte})` : ''}.</p>`;
      return;
    }
    const fila = (nom, regs, cls = '') => `<tr class="${cls}"><td>${nom}</td>` +
      ['disponibles', 'operativos', 'no_operativos'].map((k) => `<td>${nf.format(sumaN(regs, k))}</td>`).join('') + '</tr>';
    const dirs = new Set(tr.map((r) => r.direccion_territorial)).size;
    $('transporte').innerHTML = '<div class="trp"><table><thead><tr><th>Transporte</th><th>Disponibles</th><th>Operativos</th><th>No operativos</th></tr></thead><tbody>' +
      fila('Camionetas', tr.filter((r) => tipo(r) === 'camioneta')) + fila('Camiones', tr.filter((r) => tipo(r) === 'camion')) +
      (tr.some((r) => tipo(r) === 'furgoneta') ? fila('Furgonetas', tr.filter((r) => tipo(r) === 'furgoneta')) : '') + fila('Total', tr, 't') +
      `</tbody></table><p class="note">${nf.format(dirs)} dirección(es) provincial(es) o distrital(es) reportada(s) · corte ${corte}${estado.par ? ' · transporte del cantón' : ''}</p></div>`;
  }

  // ---------------- puntos de entrega y/o partida (direcciones provinciales y bodegas) ----------------
  // datos: script 16 (matriz de movilización y registro de bienes), sin nombres ni teléfonos de contacto
  const COL_FDX = '#454193', COL_NOT = '#B9B5E0', COL_ENV = '#E0A800';
  const fCorta = (s) => (s ? s.split('-').reverse().slice(0, 2).join('/') : '');
  const nomPunto = (id) => { const p = PUNTOS.find((x) => x.id === id); return p ? (p.tipo === 'Bodega' ? p.nombre : `DP ${p.provincia_dpa === 'SANTO DOMINGO DE LOS TSÁCHILAS' ? 'Santo Domingo' : titulo(p.provincia_dpa)} (${p.ciudad})`) : id; };
  const estiloPunto = (p) => {
    const rol = p.rol || '', ent = rol.includes('entrega'), par = rol.includes('partida');
    return { pane: 'puntos', radius: par && !ent ? 8 : 7, color: ent && par ? '#00796B' : '#fff', weight: ent && par ? 3.5 : 2, opacity: 1,
      fillColor: ent ? '#D6168B' : '#00796B', fillOpacity: 1 };
  };
  // cantidad registrada por tipo de registro, con columnas por transporte (sin artículo o concepto)
  function tablaSenae(regs, cls = 'sen-tab') {
    const tipos = new Map(), cols = ['Camión FedEx', 'No se transporta', 'Ya enviado'].filter((t) => regs.some((r) => r.transporte === t && Number(r.cantidad)));
    regs.forEach((r) => { const e = tipos.get(r.tipo_registro) || {}; e[r.transporte] = (e[r.transporte] || 0) + (Number(r.cantidad) || 0); tipos.set(r.tipo_registro, e); });
    const tot = (e) => cols.reduce((s, c) => s + (e[c] || 0), 0);
    const filas = [...tipos.entries()].filter(([, e]) => tot(e)).sort((a, b) => tot(b[1]) - tot(a[1]));
    if (!filas.length) return '';
    const T = Object.fromEntries(cols.map((c) => [c, filas.reduce((s, [, e]) => s + (e[c] || 0), 0)]));
    return `<table class="${cls}"><thead><tr><th>Tipo de registro</th>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>` +
      filas.map(([t, e]) => `<tr><td>${esc(t)}</td>${cols.map((c) => `<td>${e[c] ? nf.format(e[c]) : '–'}</td>`).join('')}</tr>`).join('') +
      (filas.length > 1 ? `<tr class="t"><td>Total</td>${cols.map((c) => `<td>${nf.format(T[c])}</td>`).join('')}</tr>` : '') + '</tbody></table>';
  }
  function popupPunto(p) {
    const fila = (k, v) => (v ? `<tr><td>${k}</td><td>${esc(v)}</td></tr>` : '');
    const llegan = RUTAS.filter((r) => r.entrega === p.id), salen = RUTAS.filter((r) => r.partida === p.id || r.retiro_adicional === p.id);
    const veh = (r) => `${esc(r.vehiculo)}${Number(r.n_vehiculos) > 1 ? ` (${r.n_vehiculos})` : ''}`;
    let h = `<div class="pop"><h3>${esc(p.nombre)}</h3><p class="sub3">${esc(p.rol)} · ${esc(p.ciudad)}</p><table>` +
      fila('Provincia', titulo(p.provincia_dpa)) + fila('Dirección', p.direccion) + '</table>';
    if (p.tipo !== 'Bodega') {
      h += '<table><tr class="sec"><td colspan="2">Entregas programadas aquí</td></tr></table>' + (llegan.length
        ? `<ul class="lst">${llegan.map((r) => `<li><b>${esc(r.ruta)}</b><br>Sale de ${esc(nomPunto(r.partida))} el ${fCorta(r.fecha_partida)}${r.retiro_adicional ? ` · retira kits en ${esc(nomPunto(r.retiro_adicional))}` : ''} · llega el ${fCorta(r.fecha_entrega)} · ${veh(r)}</li>`).join('')}</ul>`
        : '<p class="sub3">Sin despachos programados.</p>');
    }
    if (salen.length) {
      h += `<table><tr class="sec"><td colspan="2">${p.tipo === 'Bodega' ? 'Despachos que salen de aquí' : 'Retiro adicional de kits aquí'} (${salen.length})</td></tr></table>` +
        `<ul class="lst">${salen.map((r) => `<li><b>${fCorta(r.fecha_partida)} → ${esc(nomPunto(r.entrega))}</b> · llega el ${fCorta(r.fecha_entrega)} · ${veh(r)}</li>`).join('')}</ul>`;
    }
    const prov = SENAE.filter((r) => r.cod_prov === p.cod_prov), sale = SENAE.filter((r) => r.punto_retiro === p.id);
    if (vista() === 'senae' && p.tipo !== 'Bodega' && prov.length) h += `<table><tr class="sec"><td colspan="2">SENAE en la provincia (cantidad registrada)</td></tr></table>${tablaSenae(prov)}`;
    if (vista() === 'senae' && sale.length) h += `<table><tr class="sec"><td colspan="2">Carga que se retira aquí (cantidad registrada)</td></tr></table>${tablaSenae(sale)}`;
    const q = `${p.lat},${p.lon}`;
    return h + `<div class="acciones"><a class="a2" href="https://www.google.com/maps?q=${q}" target="_blank" rel="noopener">Ver mapa</a>` +
      `<a class="a1" href="https://www.google.com/maps/dir/?api=1&destination=${q}" target="_blank" rel="noopener">Cómo llegar</a></div></div>`;
  }
  let rendPuntos;
  const mkPunto = new Map(), mkExtra = new Map(); // id del punto -> marcador
  const enFiltro = enProv;
  // bodega, dirección provincial y centro de acopio en el mismo lugar: se corren unos píxeles para que ninguno tape a otro
  const PuntoCorrido = L.CircleMarker.extend({ _project() { L.CircleMarker.prototype._project.call(this); if (this.options.corre) { this._point = this._point.add(this.options.corre); this._updateBounds(); } } });
  const juntos = (a, b) => Math.hypot((a.lat - b.lat) * 110574, (a.lon - b.lon) * 111320) < 300;
  const corrido = (p) => ([...CENTROS, ...PUNTOS].some((x) => x.tipo !== p.tipo && juntos(x, p)) ? [p.tipo === 'Bodega' ? 12 : -12, 11] : null);
  function marcadorPunto(p) {
    rendPuntos ||= L.svg({ pane: 'puntos' });
    const cap = vista() === 'cap'; // en capacidad institucional el color es por tipo; en SENAE, por su papel en las rutas
    return new PuntoCorrido([p.lat, p.lon], { ...estiloPunto(cap ? { rol: p.tipo === 'Bodega' ? 'partida' : 'entrega' } : p), renderer: rendPuntos, corre: cap ? corrido(p) : null })
      .bindTooltip(`${esc(p.nombre)}${cap ? '' : `<br><i>${esc(p.rol)}</i>`}`, { className: 'tt', direction: 'top', offset: [0, -6] })
      .bindPopup(() => (cap ? popupCap(p) : popupPunto(p)), { maxWidth: 330, minWidth: cap ? 220 : 270 })
      .on('popupopen', () => { if (cap) { quitarSel(); estado.det = p.id; pintarDetalle(); marcarLista(); } else { rutaDe = p.id; pintarRutas(); pintarLeyenda(); } $('rDes').value = `P:${p.id}`; $('rDesTxt').hidden = true; $('rError').textContent = ''; });
  }
  function pintarPuntosEntrega() {
    if (!capaBase) return;
    capaBase.clearLayers(); mkPunto.clear();
    const v = vista(), cap = v === 'cap', vis = cap ? new Set(filtrados().map((p) => p.id)) : null;
    const lista = PUNTOS.filter((p) => (cap ? vis.has(p.id) && $(p.tipo === 'Bodega' ? 'cBodegas' : 'cDirecciones').checked : conRutas() && p.rol && enFiltro(p))); // sin rol = bodega sin rutas FedEx
    // las bodegas encima de las direcciones provinciales
    [...lista].sort((a, b) => (a.tipo === 'Bodega') - (b.tipo === 'Bodega')).forEach((p) => mkPunto.set(p.id, marcadorPunto(p).addTo(capaBase)));
    if (cap) [['nBodegas', 'Bodega'], ['nDirecciones', 'Dirección provincial']].forEach(([id, t]) => ($(id).textContent = nf.format(filtrados(t).length)));
  }
  // abre un punto desde el panel derecho
  function abrirPunto(id) {
    if (vista() === 'cap' && !mkPunto.has(id)) { const c = $(id.startsWith('B-') ? 'cBodegas' : 'cDirecciones'); if (!c.checked) { c.checked = true; actualizar(false); } }
    const m = mkPunto.get(id) || mkExtra.get(id); if (!m) return;
    map.closePopup();
    map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 9), { duration: 0.6 });
    map.once('moveend', () => m._map && m.openPopup());
  }
  function quitarSel() { const m = marcadores.get(estado.sel), c = CENTROS.find((x) => x.n === estado.sel); estado.sel = null; if (m && c) m.setIcon(icono(c, false)); }
  // rutas FedEx: curva (como la ruta de un avión) del punto de partida al de entrega; no es el recorrido por carretera
  function curva(a, b, n = 40) {
    const [y1, x1] = a, [y2, x2] = b, dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
    if (d < 1e-6) return [a, b];
    const k = Math.min(0.22 * d, 0.9), cx = (x1 + x2) / 2 - (dy / d) * k, cy = (y1 + y2) / 2 + (dx / d) * k; // arco hacia la izquierda del sentido de viaje
    return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * y1 + 2 * u * t * cy + t * t * y2, u * u * x1 + 2 * u * t * cx + t * t * x2]; });
  }
  // solo las rutas del punto elegido (clic): quedan al cerrar la ventana; cambian con otro punto y se quitan con «Limpiar filtros»
  let rendRutas, rutaDe = '';
  // punta de flecha en el extremo de entrega; va dentro del mismo SVG para que salga también en el mapa descargado
  function flecha(ln, kits) {
    const svg = rendRutas._container;
    if (!svg.querySelector('#fl-ruta')) svg.insertAdjacentHTML('afterbegin', `<defs>${[['fl-ruta', '#00796B'], ['fl-kits', '#D6168B']].map(([id, c]) =>
      `<marker id="${id}" markerUnits="userSpaceOnUse" markerWidth="30" markerHeight="16" viewBox="0 0 30 16" refX="24" refY="8" orient="auto"><path d="M0 1L15 8L0 15L4 8Z" fill="${c}" stroke="#fff" stroke-width="1"/></marker>`).join('')}</defs>`);
    ln.getElement().setAttribute('marker-end', `url(#${kits ? 'fl-kits' : 'fl-ruta'})`);
  }
  function pintarRutas() {
    if (!capaRutas) return;
    rendRutas ||= L.svg({ pane: 'rutas' });
    capaRutas.clearLayers();
    const P = new Map(PUNTOS.map((p) => [p.id, p]));
    const usados = new Set();
    if (vista() !== 'desp') rutaDe = ''; // las rutas se dibujan solo en movilización y distribución
    if (rutaDe && P.has(rutaDe)) usados.add(rutaDe);
    const linea = (o, d, r, kits) => {
      const a = P.get(o), b = P.get(d); if (!a || !b) return;
      usados.add(o); usados.add(d);
      const ln = L.polyline(curva([a.lat, a.lon], [b.lat, b.lon]), { pane: 'rutas', renderer: rendRutas, noClip: true, color: kits ? '#D6168B' : '#00796B', weight: kits ? 2 : 2.4,
        opacity: 0.85, dashArray: kits ? '5 5' : null, lineCap: 'round' })
        .bindTooltip(`<b>${esc(r.ruta)}</b><br>${kits ? `Retiro adicional de kits en ${esc(nomPunto(o))}` : `Sale de ${esc(nomPunto(o))} el ${fCorta(r.fecha_partida)}`}` +
          `<br>Llega a ${esc(nomPunto(d))} el ${fCorta(r.fecha_entrega)} · ${esc(r.vehiculo)}`, { sticky: true, className: 'tt' })
        .addTo(capaRutas);
      flecha(ln, kits);
    };
    // bodega: todas las rutas que salen · punto de entrega: las que llegan (y su retiro de kits) · retiro adicional: los kits que salen de aquí
    if (usados.size) RUTAS.forEach((r) => {
      if (r.partida === rutaDe || r.entrega === rutaDe) linea(r.partida, r.entrega, r, false);
      if (r.retiro_adicional && (r.retiro_adicional === rutaDe || r.entrega === rutaDe)) linea(r.retiro_adicional, r.entrega, r, true);
    });
    // con filtro territorial: los orígenes y destinos de otras provincias aparecen solo mientras su punto esté elegido
    // (se agregan o quitan uno por uno para no cerrar la ventana abierta)
    if (capaExtra) {
      const quiere = new Set([...usados].filter((id) => !enFiltro(P.get(id))));
      for (const [id, m] of mkExtra) if (!quiere.has(id)) { capaExtra.removeLayer(m); mkExtra.delete(id); }
      quiere.forEach((id) => { if (!mkExtra.has(id)) mkExtra.set(id, marcadorPunto(P.get(id)).addTo(capaExtra)); });
    }
    pintarSel();
  }
  // panel derecho: orígenes y destinos del punto elegido
  function pintarSel() {
    const p = PUNTOS.find((x) => x.id === rutaDe);
    $('cardSel').hidden = !p; if (!p) return;
    const llegan = RUTAS.filter((r) => r.entrega === p.id), salen = RUTAS.filter((r) => r.partida === p.id), kits = RUTAS.filter((r) => r.retiro_adicional === p.id);
    const pt = (id) => { const x = PUNTOS.find((y) => y.id === id), r = x?.rol || ''; return `<span class="pt pt-${r.includes('entrega') && r.includes('partida') ? 'ambos' : r.includes('entrega') ? 'ent' : 'par'}"></span>`; };
    const it = (id, tit, det) => `<div class="sel-it" data-id="${esc(id)}" title="Ver ${esc(nomPunto(id))} en el mapa">${pt(id)}<b>${esc(tit)}</b><small>${det}</small></div>`;
    const veh = (r) => `${esc(r.vehiculo)}${Number(r.n_vehiculos) > 1 ? ` (${r.n_vehiculos})` : ''}`;
    let h = '';
    if (llegan.length) h += `<p class="sel-sub">Orígenes: llega desde (${llegan.length})</p>` + llegan.map((r) =>
      it(r.partida, nomPunto(r.partida), `${esc(r.ruta)} · sale el ${fCorta(r.fecha_partida)} · llega el ${fCorta(r.fecha_entrega)} · ${veh(r)}`) +
      (r.retiro_adicional ? it(r.retiro_adicional, nomPunto(r.retiro_adicional), 'Retiro adicional de kits en la misma ruta') : '')).join('');
    if (salen.length) h += `<p class="sel-sub">Destinos: sale hacia (${salen.length})</p>` + salen.map((r) =>
      it(r.entrega, nomPunto(r.entrega), `${esc(r.ruta)} · sale el ${fCorta(r.fecha_partida)} · llega el ${fCorta(r.fecha_entrega)} · ${veh(r)}`)).join('');
    if (kits.length) h += `<p class="sel-sub">Destinos del retiro adicional de kits (${kits.length})</p>` + kits.map((r) =>
      it(r.entrega, nomPunto(r.entrega), `${esc(r.ruta)} · llega el ${fCorta(r.fecha_entrega)} · ${veh(r)}`)).join('');
    $('titSel').textContent = p.tipo === 'Bodega' ? p.nombre : nomPunto(p.id);
    $('totSel').textContent = `${llegan.length + salen.length + kits.length} ruta(s)`;
    $('selRutas').innerHTML = (h || '<p class="empty">Sin rutas programadas para este punto.</p>') + '<p class="note">Clic en un origen o destino para verlo en el mapa · «Limpiar filtros» quita la selección.</p>';
    document.querySelectorAll('#selRutas .sel-it').forEach((e) => (e.onclick = () => abrirPunto(e.dataset.id)));
  }
  // panel derecho: Artículos SENAE (cantidad registrada por provincia, por tipo de registro y transporte)
  function pintarSenae() {
    const regs = SENAE.filter((r) => !estado.prov || r.cod_prov === estado.prov);
    const s = (t) => regs.filter((r) => r.transporte === t).reduce((a, r) => a + (Number(r.cantidad) || 0), 0);
    const fdx = s('Camión FedEx'), noT = s('No se transporta'), env = s('Ya enviado');
    $('totSenae').textContent = `Total: ${nf.format(fdx + noT + env)}`;
    if (!SENAE.length) { $('senae').innerHTML = '<p class="empty">Sin registro de bienes.</p>'; return; }
    if (!regs.length) { $('senae').innerHTML = '<p class="empty">Sin artículos registrados para esta provincia.</p>'; return; }
    let h = `<div class="mov-tot"><div><b>${nf.format(fdx)}</b><span><i style="background:${COL_FDX}"></i>Camión FedEx</span></div>` +
      `<div><b>${nf.format(noT)}</b><span><i style="background:${COL_NOT}"></i>No se transporta</span></div>` +
      `<div><b>${nf.format(env)}</b><span><i style="background:${COL_ENV}"></i>Ya enviado</span></div></div>` + tablaSenae(regs);
    if (!estado.prov) {
      const g = new Map();
      SENAE.forEach((r) => { const e = g.get(r.cod_prov) || { nom: r.provincia_dpa, f: 0, n: 0, e: 0 }; e[{ 'Camión FedEx': 'f', 'No se transporta': 'n', 'Ya enviado': 'e' }[r.transporte]] += Number(r.cantidad) || 0; g.set(r.cod_prov, e); });
      const max = Math.max(...[...g.values()].map((e) => e.f + e.n + e.e), 1);
      h += '<p class="sub" style="margin:6px 0 2px">Total por provincia</p>' + [...g.entries()].filter(([, e]) => e.f + e.n + e.e).sort((a, b) => (b[1].f + b[1].n + b[1].e) - (a[1].f + a[1].n + a[1].e)).map(([k, e]) => {
        const t = e.f + e.n + e.e, nom = titulo(e.nom);
        return `<div class="bar" data-k="${esc(k)}" title="${esc(nom)}\nCamión FedEx: ${nf.format(e.f)}\nNo se transporta: ${nf.format(e.n)}${e.e ? `\nYa enviado: ${nf.format(e.e)}` : ''}"><span class="lb">${esc(nom)}</span>` +
          `<span class="tr dos">${[[e.f, COL_FDX], [e.n, COL_NOT], [e.e, COL_ENV]].map(([v, c]) => (v ? `<span class="fl" style="width:${(100 * v) / max}%;background:${c}"></span>` : '')).join('')}</span><span class="vl">${nf.format(t)}</span></div>`;
      }).join('');
    }
    $('senae').innerHTML = h + `<p class="note">Cantidad registrada según la fuente (suma artículos, kits y lavadoras)${estado.can ? ' · se reporta por provincia' : ''} · corte ${fecha(PUNTOS[0]?.fecha_corte || '2026-12-14')}</p>`;
    document.querySelectorAll('#senae .bar').forEach((b) => (b.onclick = () => fijar('prov', b.dataset.k)));
  }

  // ---------------- capas de amenaza (mismos datos y colores del Geoportal MTDH) ----------------
  // apagadas al inicio: cada archivo se descarga solo cuando se enciende su capa
  // cats: [valor, etiqueta, color, 1 = debajo de media: desmarcada al inicio]
  const OPA = 0.7, CRECIDA = '#1E9FD8';
  const CAPAS = {
    advertencia: { nombre: 'Alerta meteorológica INAMHI', url: 'data/advertencia_inamhi.geojson', campo: 'level', pane: 'advertencia',
      cats: [['Crecida', 'Zona de crecida (posible inundación)', CRECIDA], ['Crítico', 'Nivel crítico', '#585858'], ['Muy Alto', 'Nivel muy alto', '#E30713'], ['Alto', 'Nivel alto', '#F8931F'], ['Medio', 'Nivel medio', '#FFE500']],
      fuente: 'INAMHI, advertencia meteorológica' },
    inundaciones: { nombre: 'Susceptibilidad a inundaciones', url: 'data/susc_inundaciones.geojson', campo: 'susc', pane: 'amenaza',
      imagenes: 'data/susc_inundaciones_imagenes.json',
      cats: [['Alta', 'Alta', '#005CE6'], ['Media', 'Media', '#00C5FF'], ['Baja', 'Baja', '#BEE8FF', 1], ['Sin', 'Sin susceptibilidad', '#EAF6FD', 1]], fuente: 'MAG – CGINA / SNGR, susceptibilidad a inundaciones' },
    movmasa: { nombre: 'Susceptibilidad a movimientos en masa', imagenes: 'data/susc_movimientos_masa_imagenes.json', pane: 'amenaza',
      cats: [['Muy Alta', 'Muy alta', '#730000'], ['Alta', 'Alta', '#E60000'], ['Media', 'Media', '#E69800'], ['Baja', 'Baja', '#FFE3A0', 1], ['Sin', 'Sin susceptibilidad', '#FFF8E1', 1]], fuente: 'SNGR, susceptibilidad a movimientos en masa' },
  };
  const rayado = `background:#fff url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='19' height='12'><path d='M-2 8L8 -2M-2 14L14 -2M4 14L20 -2M10 14L22 2' stroke='${CRECIDA}' stroke-width='2'/></svg>`)}");border:2px solid ${CRECIDA}`;
  const muestra = (c) => (c[0] === 'Crecida' ? rayado : `background:${c[2]};opacity:${OPA}`);
  const fechaHora = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : String(s || ''); };
  const vencida = (p) => Date.parse(`${String(p.end).replace(' ', 'T')}-05:00`) < Date.now(); // hora de Ecuador
  const capaOn = (k) => CAPAS[k].on && CAPAS[k].vis.size > 0 && !!CAPAS[k].grupo;

  function estiloCapa(k, f) {
    const d = CAPAS[k], v = f.properties[d.campo], c = d.cats.find((x) => x[0] === v)?.[2] || '#999';
    if (v === 'Crecida') return { color: CRECIDA, weight: 2.4, opacity: 1, fill: true, fillOpacity: 1, className: 'crecida-rayado' };
    return k === 'advertencia' ? { color: c, weight: 0.6, opacity: 0.9, fillColor: c, fillOpacity: OPA } : { stroke: false, fillColor: c, fillOpacity: OPA };
  }
  async function prepararCapa(k) {
    const d = CAPAS[k], [gj, im] = await Promise.all([d.url && json(d.url), d.imagenes && json(d.imagenes)]);
    d.datos = gj; d.partes = {};
    // ráster: un PNG por categoría, más liviano que el vector; cada uno se descarga al mostrarlo
    if (im) Object.entries(im.archivos).forEach(([c, url]) => (d.partes[c] = L.imageOverlay(url, im.limites, { pane: d.pane, opacity: OPA, className: 'img-pixel' })));
    if (gj) {
      const canvas = L.canvas({ pane: d.pane }), svg = L.svg({ pane: 'crecida' }); // la crecida va en SVG por el tramado
      d.cats.filter(([c]) => !d.partes[c]).forEach(([c]) => {
        const feats = gj.features.filter((f) => f.properties[d.campo] === c);
        d.partes[c] = L.geoJSON(feats, { pane: c === 'Crecida' ? 'crecida' : d.pane, renderer: c === 'Crecida' ? svg : canvas, interactive: false, style: (f) => estiloCapa(k, f) });
      });
    }
    d.grupo = L.layerGroup();
  }
  async function mostrarCapa(k) {
    const d = CAPAS[k];
    if (d.on && !d.grupo) {
      $('loadingTxt').textContent = `Cargando ${d.nombre.toLowerCase()}…`; $('loading').classList.remove('hide');
      try { await (d.carga ||= prepararCapa(k)); } catch (e) {
        console.error(e); d.carga = null; d.on = false; document.querySelector(`[data-capa="${k}"]`).checked = false; alert('No se pudo cargar la capa.');
      } finally { $('loading').classList.add('hide'); }
    }
    if (d.grupo) {
      // de menor a mayor nivel, para que el más alto quede encima
      d.grupo.clearLayers(); [...d.cats].reverse().forEach(([c]) => { if (d.vis.has(c) && d.partes[c]) d.grupo.addLayer(d.partes[c]); });
      if (d.on) d.grupo.addTo(map); else map.removeLayer(d.grupo);
    }
    document.querySelector(`[data-capa="${k}"]`).closest('.capa-grupo').classList.toggle('apagada', !d.on);
    pintarLeyenda();
  }
  function iniciarCapas() {
    $('capasAmenaza').innerHTML = Object.entries(CAPAS).map(([k, d]) => {
      d.vis = new Set(d.cats.filter((c) => !c[3]).map((c) => c[0]));
      return `<div class="capa-grupo apagada"><label class="chk"><input type="checkbox" data-capa="${k}">${esc(d.nombre)}</label><div class="subcats">` +
        d.cats.map((c) => `<label class="chk sub-chk"><input type="checkbox" data-de="${k}" data-cat="${esc(c[0])}"${c[3] ? '' : ' checked'}><span class="sw" style="${esc(muestra(c))}"></span>${esc(c[1])}</label>`).join('') +
        (k === 'advertencia' ? '<a class="lnk-ext" href="https://servicios.inamhi.gob.ec/alertas/" target="_blank" rel="noopener noreferrer">Ver alertas vigentes del INAMHI ↗</a>' : '') + '</div></div>';
    }).join('');
    $('capasAmenaza').onchange = (e) => {
      const i = e.target, k = i.dataset.capa || i.dataset.de; if (!k) return;
      const d = CAPAS[k];
      if (i.dataset.capa) d.on = i.checked;
      else {
        if (i.checked) d.vis.add(i.dataset.cat); else d.vis.delete(i.dataset.cat);
        if (i.checked && !d.on) { d.on = true; document.querySelector(`[data-capa="${k}"]`).checked = true; } // elegir una categoría enciende la capa
      }
      mostrarCapa(k);
    };
  }
  function leyendaCapas() {
    return Object.entries(CAPAS).filter(([k]) => capaOn(k)).map(([k, d]) => {
      const p = k === 'advertencia' ? d.datos.features[0].properties : null;
      return `<div class="lg-grupo"><h4>${p ? `Alerta INAMHI n.º ${esc(p.no)}` : esc(d.nombre)}</h4>` +
        d.cats.filter((c) => d.vis.has(c[0])).map((c) => `<div class="row"><span class="sw" style="${esc(muestra(c))}"></span>${esc(c[1])}</div>`).join('') +
        (p ? `<div class="vig">Vigencia: ${esc(fechaHora(p.start))} – ${esc(fechaHora(p.end))}${vencida(p) ? ' <b>VENCIDA</b>' : ''}</div>` : '') + '</div>';
    }).join('');
  }

  // ---------------- mi ubicación (geolocalizador del navegador) ----------------
  // la posición solo se usa en el navegador: no se guarda ni aparece en el mapa descargado
  let miUbic = null, capaUbic = null;
  function territorioDe(lat, lon) { // provincia y cantón que contienen el punto
    const en = (pol) => dentro(lat, lon, pol[0].map(([x, y]) => ({ lat: y, lng: x }))) && !pol.slice(1).some((h) => dentro(lat, lon, h.map(([x, y]) => ({ lat: y, lng: x }))));
    const f = DPA.can?.features.find(({ geometry: g }) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some(en));
    if (!f) return null;
    const pr = DPA.prov.features.find((x) => x.properties.DPA_PROVIN === f.properties.DPA_PROVIN);
    return { can: titulo(f.properties.DPA_DESCAN), prov: titulo(pr?.properties.DPA_DESPRO || '') };
  }
  function quitarUbicacion() {
    if (capaUbic) map.removeLayer(capaUbic);
    capaUbic = null; miUbic = null; $('btnUbic').classList.remove('activo');
  }
  function ubicarme() {
    const b = $('btnUbic');
    if (b.classList.contains('buscando')) return;
    if (miUbic) { quitarUbicacion(); return; } // un segundo clic la quita
    if (!navigator.geolocation) { alert('Este navegador no permite obtener la ubicación.'); return; }
    b.classList.add('buscando');
    navigator.geolocation.getCurrentPosition(({ coords: c }) => {
      b.classList.remove('buscando'); b.classList.add('activo');
      miUbic = { lat: c.latitude, lon: c.longitude };
      const p = [c.latitude, c.longitude], t = territorioDe(...p), m = Math.round(c.accuracy);
      const punto = L.circleMarker(p, { pane: 'ubicacion', radius: 8, color: '#fff', weight: 3, fillColor: '#1A73E8', fillOpacity: 1 })
        .bindPopup(`<div class="pop"><h3>Usted está aquí</h3><table>${t ? `<tr><td>Provincia</td><td>${esc(t.prov)}</td></tr><tr><td>Cantón</td><td>${esc(t.can)}</td></tr>` : ''}` +
          `<tr><td>Precisión</td><td>± ${m >= 1000 ? `${nf.format(Math.round(m / 100) / 10)} km` : `${nf.format(m)} m`}</td></tr></table></div>`);
      const radio = L.circle(p, { pane: 'ubicacion', radius: c.accuracy, color: '#1A73E8', weight: 1, fillColor: '#1A73E8', fillOpacity: 0.12, interactive: false });
      capaUbic = L.layerGroup([radio, punto]).addTo(map);
      // acerca hasta que se vea el círculo de precisión
      map.once('moveend', () => capaUbic && punto.openPopup());
      map.flyTo(p, Math.min(15, map.getBoundsZoom(L.latLng(p).toBounds(Math.max(c.accuracy * 2, 400)))), { duration: 0.8 });
    }, (e) => {
      b.classList.remove('buscando');
      alert(e.code === 1 ? 'No hay permiso para ver su ubicación. Actívelo en el candado o ícono junto a la dirección de la página e intente de nuevo.'
        : 'No se pudo obtener su ubicación. Revise que la ubicación del equipo esté encendida e intente de nuevo.');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }

  // ---------------- ruta óptima: se abre en Google Maps (no requiere clave) ----------------
  function iniciarRuta() {
    const ops = [...CENTROS].sort((a, b) => a.ciudad.localeCompare(b.ciudad, 'es') || a.n - b.n)
      .map((c) => `<option value="${c.n}">${esc(c.ciudad)} – ${esc(c.direccion)}</option>`).join('');
    const otro = '<option value="otro">Otro lugar (escribir)…</option>';
    // primero los puntos de entrega y/o partida (bodegas arriba), luego los centros de acopio
    const pts = [...PUNTOS].sort((a, b) => (b.tipo === 'Bodega') - (a.tipo === 'Bodega') || a.nombre.localeCompare(b.nombre, 'es'))
      .map((p) => `<option value="P:${esc(p.id)}">${esc(nomPunto(p.id))}</option>`).join('');
    const grupos = (pts ? `<optgroup label="Bodegas y direcciones provinciales">${pts}</optgroup>` : '') + `<optgroup label="Centros de acopio">${ops}</optgroup>`;
    $('rOri').innerHTML = `<option value="yo">Mi ubicación</option>${otro}${grupos}`;
    $('rDes').innerHTML = `<option value="">Elija el destino</option>${otro}${grupos}`;
    for (const k of ['rOri', 'rDes']) {
      $(k).onchange = () => { const si = $(k).value === 'otro'; $(`${k}Txt`).hidden = !si; if (si) $(`${k}Txt`).focus(); };
      $(`${k}Txt`).onkeydown = (e) => { if (e.key === 'Enter') abrirRuta(); };
    }
    $('btnRuta').onclick = abrirRuta;
  }
  function abrirRuta() {
    const lugar = (k) => { // coordenada del centro o texto escrito
      const v = $(k).value;
      if (v === 'otro') { const t = $(`${k}Txt`).value.trim(); return t && (/ecuador/i.test(t) || /^-?\d+([.,]\d+)?\s*[,;]/.test(t) ? t : `${t}, Ecuador`); }
      if (v === 'yo') return miUbic ? `${miUbic.lat},${miUbic.lon}` : null; // sin ubicación, Google Maps usa la del equipo
      const c = v.startsWith('P:') ? PUNTOS.find((x) => x.id === v.slice(2)) : CENTROS.find((x) => String(x.n) === v); return c ? `${c.lat},${c.lon}` : '';
    };
    const o = lugar('rOri'), d = lugar('rDes');
    const error = o === '' ? 'Escriba el lugar de origen.' : !d ? 'Elija o escriba el destino.' : o === d ? 'El origen y el destino son el mismo lugar.' : '';
    $('rError').textContent = error; if (error) return;
    const u = new URL('https://www.google.com/maps/dir/');
    u.search = new URLSearchParams({ api: '1', ...(o ? { origin: o } : {}), destination: d, travelmode: 'driving' });
    window.open(u.href, '_blank', 'noopener');
  }

  // ---------------- descarga del mapa (PNG o impresión), como en el geoportal ENOS ----------------
  const cargarImg = (src) => new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
  // dibuja la parte visible del mapa (entre los paneles) capa por capa, en el mismo orden que en pantalla
  async function dibujarMapa(ctx, area, S) {
    const pos = (el) => { const r = el.getBoundingClientRect(); return [(r.left - area.left) * S, (r.top - area.top) * S, r.width * S, r.height * S]; };
    ctx.fillStyle = baseK === 'oscuro' ? '#2b2b2f' : '#dfe7f1'; ctx.fillRect(0, 0, area.width * S, area.height * S);
    const panes = Object.values(map.getPanes()).filter((p) => p.parentNode === map.getPane('mapPane'))
      .sort((a, b) => (Number(getComputedStyle(a).zIndex) || 0) - (Number(getComputedStyle(b).zIndex) || 0));
    const dibujarPane = async (pane) => {
      if (['markerPane', 'shadowPane', 'tooltipPane', 'popupPane', 'clic', 'ubicacion'].some((n) => map.getPane(n) === pane)) return;
      for (const el of pane.querySelectorAll('img, canvas, svg')) {
        if (el.tagName === 'IMG') {
          if (!el.complete || !el.naturalWidth) continue;
          const [x, y, w, h] = pos(el);
          ctx.globalAlpha = Number(getComputedStyle(el).opacity);
          if (el.classList.contains('leaflet-tile')) ctx.drawImage(el, Math.floor(x), Math.floor(y), Math.ceil(w) + 1, Math.ceil(h) + 1); else ctx.drawImage(el, x, y, w, h);
          ctx.globalAlpha = 1;
        } else if (el.tagName === 'CANVAS') { if (el.width) ctx.drawImage(el, ...pos(el)); } else {
          if (!el.childElementCount) continue;
          const c = el.cloneNode(true); c.removeAttribute('style');
          const ray = c.querySelectorAll('.crecida-rayado');
          if (ray.length) { c.insertBefore($('rayado-crecida').closest('defs').cloneNode(true), c.firstChild); ray.forEach((p) => p.setAttribute('fill', 'url(#rayado-crecida)')); }
          const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)], { type: 'image/svg+xml' }));
          try { ctx.drawImage(await cargarImg(url), ...pos(el)); } finally { URL.revokeObjectURL(url); }
        }
      }
    };
    for (const pane of panes) if (pane !== map.getPane('puntos')) await dibujarPane(pane);
    // centros de acopio: primero los que no tienen bienes y encima las esferas, como en pantalla
    const ms = [...map.getPane('markerPane').querySelectorAll('.ec')].sort((a, b) => (Number(a.style.zIndex) || 0) - (Number(b.style.zIndex) || 0));
    for (const m of ms) { const g = m.querySelector('svg'); ctx.drawImage(await cargarImg(`data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(g))}`), ...pos(g)); }
    await dibujarPane(map.getPane('puntos')); // bodegas y direcciones van encima de los centros, como en pantalla
  }
  // copia un bloque de la página fuera de pantalla y lo convierte en imagen
  async function foto(el, estilo, preparar) {
    const t = el.cloneNode(true); t.style.cssText = `position:absolute;left:-10000px;top:0;right:auto;bottom:auto;transform:none;transition:none;${estilo}`;
    document.body.appendChild(t);
    try { preparar?.(t); return await html2canvas(t, { useCORS: true, scale: 2, logging: false, backgroundColor: null }); } finally { t.remove(); }
  }
  function partir(ctx, txt, ancho) {
    const out = []; let l = '';
    txt.split(/\s+/).forEach((w) => { const t = l ? `${l} ${w}` : w; if (l && ctx.measureText(t).width > ancho) { out.push(l); l = w; } else l = t; });
    return l ? [...out, l] : out;
  }
  // espera a que terminen los acercamientos, el redibujo de las capas y las teselas del mapa base (máximo 10 s)
  async function mapaListo() {
    const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms)), fin = Date.now() + 10000;
    const cuadro = () => Promise.race([new Promise((ok) => requestAnimationFrame(ok)), pausa(1500)]);
    let antes = '';
    while (Date.now() < fin) {
      await cuadro(); await cuadro(); await pausa(200);
      const ahora = `${map.getCenter()}|${map.getZoom()}`, t = [...map.getPane('tilePane').querySelectorAll('img')];
      if (ahora === antes && t.length && t.every((i) => i.complete)) return;
      antes = ahora;
    }
  }
  async function descargarMapa(formato) {
    const btns = [...document.querySelectorAll('#expMapa button')], tit = $('expTit'), antes = tit.textContent;
    btns.forEach((b) => (b.disabled = true)); tit.textContent = 'Generando imagen…';
    // la ventana de impresión se abre con el clic: si se abre después, el navegador la bloquea
    const win = formato === 'print' ? window.open('', '_blank') : null;
    try {
      if (formato === 'print' && !win) { alert('Permita las ventanas emergentes para imprimir el mapa.'); return; }
      await mapaListo();
      const S = 2, F = 'Montserrat, Arial, sans-serif', pad = 18 * S, AN = 330;
      const m = $('map').getBoundingClientRect(), ancho = innerWidth >= 760;
      const iz = ancho && document.body.classList.contains('panel-abierto') ? $('panelIzq').offsetWidth : 0;
      const de2 = ancho && document.body.classList.contains('info-abierta') ? $('panelDer').offsetWidth : 0;
      const area = { left: m.left + iz, top: m.top, width: m.width - iz - de2, height: m.height };
      const Mw = Math.round(area.width * S), Mh = Math.round(area.height * S);

      // la leyenda va debajo del mapa para no tapar el territorio
      const cLeg = await foto(document.querySelector('.legend.centro'), `width:${area.width}px;max-width:none;max-height:none;border-radius:0;box-shadow:none;padding:8px 18px;`,
        (t) => { t.classList.remove('min'); t.querySelector('button').remove(); t.querySelector('.lg-b').style.flexDirection = 'row'; });
      const altoIzq = Mh + cLeg.height;
      // indicadores: los bloques del panel derecho que alcanzan en la altura del mapa (sin el listado)
      const cPan = await foto($('panelDer'), `width:${AN}px;height:auto;overflow:visible;border:0;box-shadow:none;`, (t) => {
        if (SOLO) { t.querySelector('.ambito').after($('kpis').cloneNode(true)); t.querySelectorAll('.otro').forEach((x) => x.remove()); }
        t.querySelector('#lista')?.closest('.card').remove(); if (!estado.det) t.querySelector('#detalle').closest('.card').remove(); t.querySelectorAll('[hidden], details:not([open]) > :not(summary)').forEach((x) => x.remove()); // html2canvas dibuja también lo que está plegado
        while (t.children.length > 3 && t.offsetHeight > altoIzq / S) t.lastElementChild.remove();
      });
      const W = Mw + cPan.width, bodyH = Math.max(altoIzq, cPan.height), headH = 62 * S;
      const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
      const activas = Object.entries(CAPAS).filter(([k]) => capaOn(k)).map(([k, d]) => {
        const p = k === 'advertencia' && d.datos.features[0].properties;
        return p ? `${d.fuente} n.º ${p.no} (vigencia: ${fechaHora(p.start)} – ${fechaHora(p.end)}${vencida(p) ? ', VENCIDA' : ''})` : d.fuente;
      });
      const fte = { cap: `MTDH, ${tiposVer()} (bases al 15/12/2026)${VER_TRANSPORTE ? '; transporte (corte 11/12/2026)' : ''}${STOCK.length ? `; bienes en centros de acopio, aplicativo «Juntos ante el Fenómeno de El Niño» (corte ${corteStock()})` : ''}`, dem: `SNGR, SitRep n.º ${DEMANDA[0]?.sitrep} (corte ${fecha(DEMANDA[0]?.fecha_corte)}) y MTDH, registro de entregas ENOS (24/09 al 14/12/2026)`,
        comp: 'MTDH, planificación de entregas ENOS (corte 14/12/2026)', senae: 'MTDH, registro de bienes y matriz de movilización (corte 15/12/2026)', disp: 'MTDH, reporte de kits disponibles (15/12/2026)',
        desp: 'MTDH, matriz de movilización (corte 15/12/2026)',
        bre: `MTDH, reporte de kits disponibles (15/12/2026); ${reqFam() ? `requeridos: 1 kit por familia damnificada, SNGR, SitRep n.º ${DEMANDA[0]?.sitrep}` : `mínimo referencial de ${MIN_KITS} kits por provincia`}` }[vista()];
      const pie = [`Fuentes: ${fte}; DPA 2026, Ministerio de Gobierno (MDG)${activas.length ? `; ${activas.join('; ')}` : ''}. Mapa base: ${ATRIB[baseK]}.`,
        `Elaboración: DGID – SGDE – Viceministerio Estratégico – MTDH. Generado: ${new Date().toLocaleDateString('es-EC')}.`];
      const fPie = `500 ${9.5 * S}px ${F}`; ctx.font = fPie;
      const lineas = pie.flatMap((p) => partir(ctx, p, W - 2 * pad));
      cv.width = W; cv.height = headH + bodyH + lineas.length * 13 * S + 16 * S;
      ctx.fillStyle = '#f4f6fb'; ctx.fillRect(0, 0, W, cv.height);

      // mapa (recortado a su área), norte y escala
      ctx.save(); ctx.beginPath(); ctx.rect(0, headH, Mw, Mh); ctx.clip(); ctx.translate(0, headH);
      await dibujarMapa(ctx, area, S);
      const n = await cargarImg(`data:image/svg+xml,${encodeURIComponent(document.querySelector('.north svg').outerHTML.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="68"'))}`);
      ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(12 * S, 12 * S, 34 * S, 40 * S); ctx.drawImage(n, 18 * S, 15 * S, 22 * S, 34 * S);
      const esc1 = document.querySelector('.leaflet-control-scale-line'), ew = esc1.offsetWidth * S;
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(12 * S, 60 * S, ew, 17 * S); ctx.strokeStyle = '#444'; ctx.lineWidth = 2 * S;
      ctx.beginPath(); ctx.moveTo(12 * S, 60 * S); ctx.lineTo(12 * S, 77 * S); ctx.lineTo(12 * S + ew, 77 * S); ctx.lineTo(12 * S + ew, 60 * S); ctx.stroke();
      ctx.fillStyle = '#222'; ctx.font = `600 ${10 * S}px ${F}`; ctx.textBaseline = 'middle'; ctx.fillText(esc1.textContent, 16 * S, 68 * S);
      ctx.restore();
      ctx.fillStyle = '#fff'; ctx.fillRect(0, headH + Mh, Mw, bodyH - Mh); ctx.drawImage(cLeg, 0, headH + Mh);
      ctx.drawImage(cPan, Mw, headH);

      // encabezado institucional
      ctx.fillStyle = '#454193'; ctx.fillRect(0, 0, W, headH);
      [['#FFC60A', 0, 0.5], ['#454193', 0.5, 0.25], ['#ED1C26', 0.75, 0.25]].forEach(([c, x, w]) => { ctx.fillStyle = c; ctx.fillRect(W * x, headH - 5 * S, W * w, 5 * S); });
      const logo = document.querySelector('.logo-gob'), lh = 40 * S, lw = logo.naturalWidth ? (lh * logo.naturalWidth) / logo.naturalHeight : 0;
      if (lw) ctx.drawImage(logo, W - pad - lw, (headH - 5 * S - lh) / 2, lw, lh);
      const texto = (t, peso, px, y) => { // reduce la letra si el texto llega al logotipo
        const libre = W - lw - 3 * pad; ctx.font = `${peso} ${px * S}px ${F}`;
        const a = ctx.measureText(t).width; if (a > libre) ctx.font = `${peso} ${(px * S * libre) / a}px ${F}`;
        ctx.fillText(t, pad, y * S);
      };
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      texto(document.querySelector('.brand-text h1').textContent, 700, 17, 26); texto(document.querySelector('.brand-text p').textContent, 500, 11.5, 44);

      // pie: fuentes y elaboración
      const y0 = headH + bodyH; ctx.fillStyle = '#fff'; ctx.fillRect(0, y0, W, cv.height - y0);
      ctx.fillStyle = '#5a6072'; ctx.font = fPie; lineas.forEach((l, i) => ctx.fillText(l, pad, y0 + (17 + 13 * i) * S));

      const nombre = `mapa_${{ cap: 'capacidad_institucional', dem: `asistencia_humanitaria_entregada${estado.dem === 'impactadas' ? '' : `_${estado.dem}`}`, comp: 'stock_comprometido', senae: 'senae', disp: 'stock_disponible', desp: 'despachos_programados', bre: `brechas_${estado.bre}` }[vista()]}_${norm($('ambito').firstChild.textContent).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
      if (formato === 'print') {
        win.document.write(`<!DOCTYPE html><title>${nombre}</title><style>@page{size:landscape;margin:8mm}html,body{margin:0}img{width:100%;height:auto}</style><img src="${cv.toDataURL('image/png')}" onload="setTimeout(function(){window.print()},200)">`);
        win.document.close();
      } else {
        const blob = await new Promise((ok) => cv.toBlob(ok, 'image/png'));
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${nombre}.png`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
    } catch (e) { console.error(e); win?.close(); alert('No se pudo generar la imagen del mapa. Espere a que cargue el mapa base e intente de nuevo.'); }
    finally { tit.textContent = antes; btns.forEach((b) => (b.disabled = false)); }
  }

  function actualizar(ajustar) {
    const ver = vista() === 'cap' && $('cCentros').checked;
    if (ver && !map.hasLayer(capa)) capa.addTo(map); else if (!ver && map.hasLayer(capa)) map.removeLayer(capa);
    pintarCoro(); pintarEntregas(); pintarLeyenda(); pintarPuntos(ajustar); pintarPuntosEntrega(); pintarRutas(); pintarPanel(); pintarLeyenda(); }

  // ---------------- cambio de módulo y de opciones ----------------
  const MODS = ['cap', 'dem', 'bie', 'mov', 'bre'];
  function cambiarVista(ajustar = false) {
    const v = vista(), act = [estado.mod, v];
    document.querySelectorAll('[data-en]').forEach((e) => (e.hidden = !e.dataset.en.split(' ').some((x) => act.includes(x))));
    document.querySelectorAll('#modulos [data-mod]').forEach((b) => { const a = b.dataset.mod === estado.mod; b.classList.toggle('activo', a); if (a) { b.setAttribute('aria-current', 'page'); b.parentElement.scrollLeft = b.offsetLeft - 60; } else b.removeAttribute('aria-current'); });
    [['opDem', estado.dem], ['opBie', estado.bie], ['opBre', estado.bre]].forEach(([id, val]) => document.querySelectorAll(`#${id} button`).forEach((b) => { b.classList.toggle('activo', b.dataset.v === val); b.setAttribute('aria-pressed', b.dataset.v === val); }));
    document.querySelectorAll('[data-sub]').forEach((e) => (e.hidden = e.dataset.sub !== estado.bie));
    $('lblGrupo').hidden = v !== 'comp'; $('notaSenae').hidden = v !== 'senae'; $('subReq').hidden = estado.bre !== 'cobertura';
    $('fSub').hidden = soloProv();
    $('notaFiltro').textContent = soloProv() ? 'También puede filtrar haciendo clic en una provincia del mapa. Este dato se reporta por provincia.' : `También puede filtrar haciendo clic en el mapa: provincia → cantón → parroquia.${v === 'dem' ? ' Los damnificados y afectados se reportan solo por provincia.' : ''}`;
    $('notaBre').textContent = estado.bre === 'alertas' ? `Rojo y tomate: menos de ${MIN_KITS} kits, necesita adquirir. Verde: suficiente. Morado: más de ${nf.format(MAX_KITS)} kits, necesita redistribución.` : reqFam() ? 'Kits disponibles frente a las familias damnificadas del SitRep. No descuenta los kits ya entregados.' : `Kits disponibles frente a un mínimo referencial de ${MIN_KITS} por provincia.`;
    map.closePopup(); $('panelDer').scrollTop = 0;
    // la búsqueda solo aplica a los puntos de capacidad institucional
    if (v !== 'cap') estado.cen = null;
    if (v !== 'cap' && estado.txt) { estado.txt = ''; $('fTxt').value = ''; }
    if (soloProv() && estado.can) fijar('prov', estado.prov); else { pintarDpa(); actualizar(ajustar); }
  }
  function irModulo(m) {
    if (SOLO) return;
    if (!MODS.includes(m)) { document.body.classList.add('en-inicio'); return; }
    const deInicio = document.body.classList.contains('en-inicio');
    document.body.classList.remove('en-inicio'); estado.mod = m;
    if (deInicio) map.invalidateSize();
    cambiarVista();
    if (deInicio && !estado.prov) verPais(false);
  }
  const aHash = () => irModulo(location.hash.slice(1));

  // ---------------- descarga Excel: una hoja por tema, con el territorio filtrado ----------------
  const MORADO = 'FF8C79B8', AZUL = 'FF454193', VERDE = 'FF2E7D32', NARANJA = 'FFB45309';
  const GRUPOS = [ // [título, color, columnas: [encabezado, clave, ancho]]
    ['Punto', MORADO, [['N.º', '_n', 5], ['Tipo de punto', 'tipo', 18], ['Nombre', 'nombre', 34], ['Responsable', 'responsable', 30]]],
    ['DPA 2026 – MDG', AZUL, [['Cód. provincia', 'cod_prov', 9], ['Provincia', 'provincia_dpa', 20], ['Cód. cantón', 'cod_canton', 9], ['Cantón', 'canton_dpa', 20],
      ['Cód. parroquia', 'cod_parroquia', 10], ['Parroquia', 'parroquia_dpa', 22]]],
    ['Ubicación', VERDE, [['Dirección', 'direccion', 44], ['Latitud', 'lat', 11], ['Longitud', 'lon', 11], ['Google Maps', '_gmaps', 13]]],
    ['Atención', MORADO, [['Días de atención', 'dias_atencion', 28], ['Horario', 'horario', 13]]],
    ['Exposición a amenazas (hasta 200 m)', NARANJA, [['Inundaciones', '_expI', 26], ['Movimientos en masa', '_expM', 26]]],
  ];
  async function descargarExcel() {
    const lista = filtrados();
    const btn = $('btnXlsx'); btn.disabled = true;
    try {
      const wb = new ExcelJS.Workbook(); wb.creator = 'DGID – SGDE – MTDH';
      const ws = wb.addWorksheet('CAPACIDAD_INSTITUCIONAL', { views: [{ showGridLines: false }] });
      const cols = GRUPOS.flatMap((g) => g[2]);
      const ncol = cols.length;
      const borde = { style: 'thin', color: { argb: 'FFB9A9DA' } };
      const bordes = { top: borde, left: borde, bottom: borde, right: borde };
      ws.getCell(1, 1).value = `Capacidad institucional: ${tiposVer()} – MTDH`;
      ws.getCell(1, 1).font = { name: 'Arial', size: 14, bold: true, color: { argb: AZUL } };
      const amb = $('ambito').innerText.split(/\n+/).map((s) => s.replace(/^·\s*/, '').trim()).filter(Boolean).join(' · ');
      ws.getCell(2, 1).value = `Fuentes: MTDH, bases al 15/12/2026; codificación DPA 2026 (MDG). Coordenadas WGS84 (EPSG:4326). Selección: ${amb}${estado.cen ? ` · centro de acopio n.º ${estado.cen}` : ''}${estado.txt ? ` · búsqueda «${estado.txt}»` : ''}. Descargado: ${new Date().toLocaleDateString('es-EC')}.`;
      ws.getCell(2, 1).font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF595959' } };
      let c0 = 1;
      for (const [tit, color, cs] of GRUPOS) {
        ws.mergeCells(4, c0, 4, c0 + cs.length - 1);
        const g = ws.getCell(4, c0); g.value = tit;
        for (let k = 0; k < cs.length; k++) {
          for (const r of [4, 5]) {
            const cell = ws.getCell(r, c0 + k);
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
            cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
            cell.border = bordes;
          }
          ws.getCell(5, c0 + k).value = cs[k][0];
          ws.getColumn(c0 + k).width = cs[k][2];
        }
        c0 += cs.length;
      }
      ws.getRow(5).height = 44;
      lista.forEach((c, i) => {
        const r = 6 + i;
        cols.forEach(([, k], j) => {
          const cell = ws.getCell(r, j + 1);
          let v = k === '_n' ? i + 1 : c[k];
          // enlace a Google Maps armado con la coordenada publicada
          if (k === '_gmaps') v = { text: 'Ver en Google Maps', hyperlink: `https://www.google.com/maps?q=${c.lat},${c.lon}` };
          if (k === 'lat' || k === 'lon') { cell.numFmt = '0.000000'; v = Number(v); }
          cell.value = v ?? '';
          cell.font = { name: 'Arial', size: 10, ...(k === '_gmaps' ? { color: { argb: 'FF0563C1' }, underline: true } : {}) };
          cell.alignment = { horizontal: k === 'direccion' ? 'left' : 'center', vertical: 'middle', wrapText: true };
          cell.border = bordes;
          if (k === 'provincia_dpa') { cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF4B2A84' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEE9F6' } }; }
        });
        ws.getRow(r).height = 30;
      });
      ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + lista.length, column: ncol } };

      // stock y transporte del territorio filtrado (DPA 2026 MDG)
      const dpaCols = [['Cód. provincia', 'cod_prov', 9], ['Provincia', 'provincia_dpa', 18], ['Cód. cantón', 'cod_canton', 9], ['Cantón', 'canton_dpa', 18]];
      const extra = [
        ['BIENES_CENTROS_ACOPIO', stockSel(), [['Fecha de corte', 'fecha_corte', 12], ['Hora', 'hora_corte', 8], ['N.º de centro', 'n', 9], ['Código', 'codigo', 12], ['Centro de acopio', 'centro', 30], ...dpaCols, ['Cód. parroquia', 'cod_parroquia', 10], ['Parroquia', 'parroquia_dpa', 24],
          ...(REP ? [[conEst('Kits recibidos'), 'ingresos', 13], ['Kits que llegaron de otros centros', 'tras_recibidos', 16], ['Kits entregados', 'egresos', 11], ['Kits enviados a otros centros', 'tras_enviados', 16], ['Kits por entregar', 'por_entregar', 11], ['Kits por recibir de otros centros', 'por_recibir', 16], [conEst('Kits en stock'), 'stock_total', 13], ['Agua en stock (envases)', 'agua_stock', 12], ['Otros bienes en stock', 'otros_stock', 12]]
            : [['Ingresos', 'ingresos', 11], ['Egresos', 'egresos', 11], ['Stock (ingresos − egresos)', 'stock_total', 14]])], 'FF4B1786'],
        ['BIENES_DETALLE', (() => { const m = new Map(stockSel().map((s) => [s.n, s])); return BIENES.filter((b) => m.has(b.n)).map((b) => ({ ...m.get(b.n), ...b })); })(), [['N.º de centro', 'n', 9], ['Código', 'codigo', 12], ['Centro de acopio', 'centro', 30], ...dpaCols, ['Cód. parroquia', 'cod_parroquia', 10], ['Parroquia', 'parroquia_dpa', 24],
          ['Grupo de bienes', 'tipo_bien', 24], ['Bien', 'bien', 24], ...NUM_G.map(([k, t]) => [t, k, 11])], 'FF4B1786'],
        ['TRASLADOS', traslDe(new Set(stockSel().map((s) => s.n))), [['Código', 'codigo', 16], ['Fecha de despacho', 'fecha', 12], ['N.º origen', 'n_origen', 8], ['Centro de origen', 'origen', 28], ['Provincia de origen', 'prov_origen', 22], ['N.º destino', 'n_destino', 8], ['Centro de destino', 'destino', 28], ['Provincia de destino', 'prov_destino', 30],
          ['Kits enviados', 'kits', 10], ['Kits por recibir', 'kits_por_recibir', 10], ['Bienes enviados (cada kit cuenta como uno)', 'enviados', 16], ['Bienes recibidos en destino', 'recibidos', 14], ['Bienes por recibir', 'por_recibir', 12], ['Estado', 'estado', 16], ['Detalle de la ayuda', 'detalle', 80]], 'FF4B1786'],
        ['TRANSPORTE', TRANS.filter(enProvCan), [['Fecha de corte', 'fecha_corte', 12], ...dpaCols, ['Nivel', 'nivel_territorial', 11],
          ['Dirección territorial', 'direccion_territorial', 44], ['Tipo de vehículo', 'tipo_vehiculo', 12], ['Disponibles', 'disponibles', 11],
          ['Operativos', 'operativos', 11], ['No operativos', 'no_operativos', 11]], AZUL],
        ['DEMANDA_SITREP', DEMANDA.filter(enProv), [['SitRep', 'sitrep', 8], ['Fecha de corte', 'fecha_corte', 12], ['Cód. provincia', 'cod_prov', 9], ['Provincia', 'provincia_dpa', 26], ['Eventos', 'eventos', 10], ['Personas damnificadas', 'damnificadas', 13],
          ['Personas afectadas', 'afectadas', 12], ['Total damnificadas y afectadas', 'impactadas', 14], ['Familias damnificadas', 'familias_damnificadas', 13], ['Familias afectadas', 'familias_afectadas', 12], ['Personas fallecidas', 'fallecidas', 11], ['Viviendas afectadas', 'viviendas_afectadas', 12], ['Viviendas destruidas', 'viviendas_destruidas', 12]], 'FFB3261E'],
        ['STOCK_COMPROMETIDO', COMP.filter((r) => enProvCan(r) && (!estado.par || r.cod_parroquia === poligonoSel())), [['Fecha planificada', 'fecha_planificada', 12], ...dpaCols, ['Cód. parroquia', 'cod_parroquia', 10], ['Parroquia', 'parroquia_dpa', 20], ['Nivel', 'tipo_parroquia', 18],
          ['Grupo', 'grupo', 22], ['Producto', 'producto', 22], ['Unidad', 'unidad', 11], ['Cantidad', 'cantidad', 10]], 'FF6A4FB3'],
        ['ENTREGAS_EFECTIVAS', ENTR.filter((r) => enProvCan(r) && (!estado.par || r.cod_parroquia === poligonoSel())), [['Fecha de entrega', 'fecha', 12], ...dpaCols, ['Cód. parroquia', 'cod_parroquia', 10], ['Parroquia', 'parroquia_dpa', 28],
          ['Origen', 'origen', 14], ['Tipo de kit', 'tipo', 22], ['Kits', 'kits', 9], ['Familias', 'familias', 10], ['Días hasta el registro', 'dias_registro', 12]], 'FF2B855C'],
        ['DESPACHOS', RUTAS.filter(enProv).map((r) => ({ ...r, _de: nomPunto(r.partida), _ret: r.retiro_adicional ? nomPunto(r.retiro_adicional) : '', _a: nomPunto(r.entrega), _est: estadoDesp(r).txt })), [['Ruta', 'ruta', 32], ['Punto de partida', '_de', 26], ['Retiro adicional de kits', '_ret', 26],
          ['Punto de entrega', '_a', 30], ['Provincia de entrega', 'provincia_dpa', 24], ['Fecha de salida', 'fecha_partida', 12], ['Llegada prevista', 'fecha_entrega', 12], ['Vehículo', 'vehiculo', 16], ['Volumen (m³)', 'volumen_m3', 11], ['Peso (kg)', 'peso_kg', 11], ['Estado según fechas programadas', '_est', 30]], AZUL],
        ['BRECHAS', brechas(false).filter(enProv).map((x) => { const f = brechas(true).find((y) => y.cod_prov === x.cod_prov); return { ...x, _sem: x.sem.txt, _al: x.alerta.txt, cob: Math.floor(x.cob), _fam: f.req, _cobf: f.req ? Math.floor(f.cob) : 'No aplica', _semf: f.sem.txt }; }), [['Cód. provincia', 'cod_prov', 9], ['Provincia', 'provincia_dpa', 26], ['Kits requeridos (mínimo referencial)', 'req', 14], ['Kits disponibles', 'disp', 12],
          ['Cobertura potencial (%)', 'cob', 12], ['Semáforo', '_sem', 24], ['Alerta de stock', '_al', 26], ['Kits que faltan para el mínimo', 'falta', 14], [`Kits sobre ${MAX_KITS}`, 'exced', 12],
          ['Familias damnificadas (SitRep)', '_fam', 14], ['Cobertura con 1 kit por familia damnificada (%)', '_cobf', 16], ['Semáforo por familias', '_semf', 26]], VERDE],
      ];
      for (const [nombre, filas, cm, color] of (SOLO ? extra.slice(0, 4) : extra).filter((e) => (VER_TRANSPORTE || e[0] !== 'TRANSPORTE') && (REP || e[0] !== 'TRASLADOS'))) {
        const wm = wb.addWorksheet(nombre, { views: [{ showGridLines: false }] });
        cm.forEach(([h, , w], j) => {
          const cell = wm.getCell(1, j + 1); cell.value = h; wm.getColumn(j + 1).width = w;
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
          cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = bordes;
        });
        wm.getRow(1).height = 36;
        filas.forEach((r, i) => cm.forEach(([, k], j) => {
          const cell = wm.getCell(2 + i, j + 1), v = r[k] ?? '';
          cell.value = /^\d+(\.\d+)?$/.test(String(v)) && !k.startsWith('cod_') ? Number(v) : v;
          cell.font = { name: 'Arial', size: 10 }; cell.border = bordes;
        }));
        if (!filas.length) { wm.getCell(2, 1).value = 'Sin registros para este territorio.'; wm.getCell(2, 1).font = { name: 'Arial', size: 10, italic: true }; }
      }

      // SENAE: la Consulta del registro de bienes sin elegir provincia (nacional: todas; con provincia: solo esa)
      if (!SOLO) {
        const filas = SENAE_DET.filter((r) => !estado.prov || r.cod_prov === estado.prov);
        const P = new Map(PUNTOS.map((p) => [p.id, p]));
        const cm = [['N.º', 'n', 6], ['Provincia', 'provincia_dpa', 20], ['Tipo de registro', 'tipo_registro', 26], ['Artículo o concepto', 'articulo', 30],
          ['Cantidad registrada', 'cantidad', 11], ['Fuente', 'fuente', 26], ['Observación', 'observacion', 26], ['Transporte', 'transporte', 24], ['Ruta', 'ruta', 28],
          ['Punto de retiro', 'punto_retiro', 24], ['Latitud retiro', '_latR', 11], ['Longitud retiro', '_lonR', 11], ['Fecha de retiro', 'fecha_retiro', 11],
          ['Punto de entrega', 'punto_entrega', 24], ['Latitud entrega', '_latE', 11], ['Longitud entrega', '_lonE', 11], ['Fecha de entrega', 'fecha_entrega', 11],
          ['Tipo de vehículo', 'tipo_vehiculo', 14], ['Estado de entrega', 'estado_entrega', 12], ['Entrega vigente', 'entrega_vigente', 11]];
        const wm = wb.addWorksheet('SENAE', { views: [{ state: 'frozen', xSplit: 3, ySplit: 4, showGridLines: false }] });
        wm.getCell(1, 1).value = 'Artículos SENAE: registro de bienes por provincia y transporte (16 al 22 de diciembre de 2026)';
        wm.getCell(1, 1).font = { name: 'Arial', size: 14, bold: true, color: { argb: AZUL } };
        wm.getCell(2, 1).value = `Fuente: MTDH, registro de bienes por provincia y transporte y matriz de movilización (corte 15/12/2026). Selección: ${estado.prov ? titulo(filas[0]?.provincia_dpa || '') : 'nacional, todas las provincias'}` +
          `${estado.can ? ' (se reporta por provincia)' : ''}. Coordenadas WGS84 de la dirección provincial o bodega. Descargado: ${new Date().toLocaleDateString('es-EC')}.`;
        wm.getCell(2, 1).font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF595959' } };
        cm.forEach(([h, k, w], j) => {
          const cell = wm.getCell(4, j + 1); cell.value = h; wm.getColumn(j + 1).width = w;
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: k.startsWith('_') ? VERDE : AZUL } };
          cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = bordes;
        });
        wm.getRow(4).height = 36;
        const dia = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3])) : s || '—'; };
        filas.forEach((r, i) => cm.forEach(([, k], j) => {
          const cell = wm.getCell(5 + i, j + 1), pr = P.get(r.id_retiro), pe = P.get(r.id_entrega);
          let v = { _latR: pr?.lat, _lonR: pr?.lon, _latE: pe?.lat, _lonE: pe?.lon }[k];
          if (k.startsWith('_')) { if (v != null) cell.numFmt = '0.000000'; v = v ?? ''; }
          else if (k === 'n' || k === 'cantidad') { v = r[k] === '' ? '' : Number(r[k]); if (k === 'cantidad') cell.numFmt = '#,##0'; }
          else if (k.startsWith('fecha') || k === 'entrega_vigente') { v = dia(r[k]); if (v instanceof Date) cell.numFmt = 'dd/mm/yyyy'; }
          else if (k === 'provincia_dpa') v = titulo(r[k]);
          else v = r[k] || '—';
          cell.value = v; cell.font = { name: 'Arial', size: 10 }; cell.border = bordes;
          cell.alignment = { vertical: 'middle', wrapText: true, horizontal: ['n', 'cantidad'].includes(k) || k.startsWith('_') || k.startsWith('fecha') || k === 'entrega_vigente' ? 'center' : 'left' };
        }));
        const u = 4 + filas.length;
        if (filas.length) {
          wm.autoFilter = { from: { row: 4, column: 1 }, to: { row: u, column: cm.length } };
          // total que respeta el filtro de Excel
          wm.getCell(u + 1, 4).value = 'Total (filas visibles)';
          wm.getCell(u + 1, 5).value = { formula: `SUBTOTAL(9,E5:E${u})`, result: filas.reduce((s, r) => s + (Number(r.cantidad) || 0), 0) };
          wm.getCell(u + 1, 5).numFmt = '#,##0';
          [4, 5].forEach((c) => (wm.getCell(u + 1, c).font = { name: 'Arial', size: 10, bold: true }));
        } else { wm.getCell(5, 1).value = 'Sin artículos registrados para esta provincia.'; wm.getCell(5, 1).font = { name: 'Arial', size: 10, italic: true }; }
      }

      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const sufijo = norm($('ambito').firstChild.textContent).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      a.download = `monitoreo_territorial_${sufijo}.xlsx`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { console.error(e); alert('No se pudo generar el Excel.'); }
    btn.disabled = false;
  }

  // ---------------- interfaz ----------------
  function iniciarInterfaz() {
    if (SOLO) { $('franja').appendChild($('kpis')); $('cCoro').checked = false; } // datos generales arriba; el stock por territorio se ve al marcarlo en «Capas»
    const ajustar = () => setTimeout(() => map.invalidateSize(), 260);
    if (window.innerWidth < 760) document.body.classList.remove('panel-abierto', 'info-abierta');
    $('btnPanel').onclick = () => { const ab = document.body.classList.toggle('panel-abierto'); $('btnPanel').setAttribute('aria-expanded', ab); ajustar(); };
    $('btnInfo').onclick = () => { document.body.classList.toggle('info-abierta'); ajustar(); };
    $('btnPie').onclick = () => { const ab = $('pie').classList.toggle('abierto'); $('btnPie').setAttribute('aria-expanded', ab); };
    document.querySelectorAll('#segBase .seg-btn').forEach((b) => (b.onclick = () => {
      document.querySelectorAll('#segBase .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      cambiarBase(b.dataset.base);
    }));
    llenar($('fProv'), unicos(TERR, (c) => c.cod_prov, (c) => c.provincia_dpa), 'Todas');
    $('fProv').onchange = () => fijar('prov', $('fProv').value);
    $('fCan').onchange = () => fijar('can', $('fCan').value);
    $('fPar').onchange = () => fijar('par', $('fPar').value);
    let t; $('fTxt').oninput = () => { clearTimeout(t); t = setTimeout(() => { estado.txt = $('fTxt').value.trim(); estado.cen = null; actualizar(true); }, 250); };
    $('cEntr').onchange = () => { pintarEntregas(); pintarLeyenda(); };
    ['cCentros', 'cBodegas', 'cDirecciones', 'cTras'].forEach((id) => ($(id).onchange = () => {
      const p = PUNTOS.find((x) => x.id === estado.det); if (p && !incluye(p.tipo)) { estado.det = ''; map.closePopup(); } // el punto elegido deja de mostrarse
      actualizar(false);
    }));
    $('cCoro').onchange = () => { pintarCoro(); pintarLeyenda(); };
    document.querySelectorAll('#modulos [data-mod]').forEach((b) => (b.onclick = () => (location.hash = b.dataset.mod)));
    $('btnInicio').onclick = () => (location.hash = 'inicio');
    $('fReq').options[0].textContent = `Mínimo de ${MIN_KITS} por provincia`; $('fReq').onchange = () => { estado.req = $('fReq').value; cambiarVista(); };
    document.querySelectorAll('.p-min').forEach((e) => (e.textContent = nf.format(MIN_KITS))); document.querySelectorAll('.p-max').forEach((e) => (e.textContent = nf.format(MAX_KITS)));
    window.addEventListener('hashchange', aHash);
    [['opDem', 'dem'], ['opBie', 'bie'], ['opBre', 'bre']].forEach(([id, k]) => document.querySelectorAll(`#${id} button`).forEach((b) => (b.onclick = () => { estado[k] = b.dataset.v; cambiarVista(); })));
    document.querySelectorAll('input[name=rBie]').forEach((i) => (i.onchange = () => { estado.asis = i.value; cambiarVista(); }));
    $('fGrupo').innerHTML = '<option value="">Todos los grupos</option>' + [...new Set(COMP.map((r) => r.grupo))].sort((a, b) => a.localeCompare(b, 'es')).map((g) => `<option>${esc(g)}</option>`).join('');
    $('fGrupo').onchange = () => { estado.grupo = $('fGrupo').value; pintarDpa(); actualizar(false); };
    $('btnLimpiar').onclick = () => { rutaDe = ''; pintarRutas(); $('fTxt').value = ''; estado.txt = ''; estado.sel = null; estado.det = ''; estado.grupo = ''; $('fGrupo').value = ''; map.closePopup(); fijar('prov', ''); };
    $('btnTodos').onclick = () => { estado.sel = null; estado.det = ''; map.closePopup(); fijar('prov', ''); };
    $('btnXlsx').onclick = descargarExcel;
    document.querySelectorAll('#expMapa button').forEach((b) => (b.onclick = () => descargarMapa(b.dataset.fmt)));
    iniciarCapas();
    iniciarRuta();
  }

  async function iniciar() {
    try {
      iniciarMapa(); iniciarLeyenda();
      const otro = (u) => (SOLO ? [] : csv(u));
      const [gj, prov, can, par, tr, dm, co, di, rs, pe, ru, se, sd, en, pm, sc, tc, rc, rb, rt, rz] = await Promise.all([json('data/centros_acopio.geojson'), json('data/dpa_provincias.geojson'),
        json('data/dpa_cantones.geojson'), json('data/dpa_parroquias_centros.geojson'),
        VER_TRANSPORTE ? csv('data/transporte.csv') : [], otro('data/demanda_sitrep.csv'), otro('data/stock_comprometido.csv'), otro('data/stock_disponible.csv'), csv('data/responsables.csv'),
        json('data/puntos_entrega.geojson').catch(() => ({ features: [] })), otro('data/rutas_fedex.csv'), otro('data/articulos_senae.csv'), otro('data/articulos_senae_detalle.csv'), otro('data/entregas_efectivas.csv'), otro('data/parametros.csv'), csv('data/stock_centros.csv'), csv('data/bienes_centros.csv'),
        ...['centros', 'bienes', 'traslados', 'resumen'].map((x) => (SOLO ? csv(`data/reporte_${x}.csv`) : []))]);
      const par1 = (k, d) => { const n = Number(pm.find((x) => x.parametro === k)?.valor); return n > 0 ? n : d; };
      MIN_KITS = par1('minimo_kits', MIN_KITS); MAX_KITS = par1('redistribucion_kits', MAX_KITS);
      CENTROS = gj.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
        _expI: expoTxt(f.properties.exp_inund), _expM: expoTxt(f.properties.exp_movma) }));
      const numN = (r) => ({ ...r, ...Object.fromEntries(['n', 'ingresos', 'egresos', 'stock_total', 'por_entregar', 'en_camino', 'por_recibir', 'tras_recibidos', 'tras_enviados', 'agua_stock', 'otros_stock', 'recibio'].map((k) => [k, Number(r[k]) || 0])) });
      REP = rc.length > 0 && rb.length > 0; STOCK = (REP ? rc : sc).map(numN); BIENES = (REP ? rb : tc).map(numN);
      if (REP) {
        TRASL = rt.map((t) => ({ ...t, ...Object.fromEntries(['n_origen', 'n_destino', 'kits', 'kits_por_recibir', 'enviados', 'recibidos', 'por_recibir'].map((k) => [k, Number(t[k]) || 0])) })); RESUMEN = rz;
        NUM = [['stock_total', 'Kits'], ['agua_stock', 'Agua'], ['otros_stock', 'Otros']]; NUM_G = [['stock_total', 'En stock']];
      }
      document.body.classList.toggle('con-rep', REP);
      if (STOCK.length) document.querySelectorAll('.p-corte').forEach((e) => (e.textContent = corteStock())); // fecha y hora de la última actualización
      const cero = { ingresos: 0, egresos: 0, stock_total: 0, por_recibir: 0 };
      CENTROS.forEach((c) => (c.stock = STOCK.find((s) => s.n === c.n) || cero));
      TRANS = tr; DEMANDA = dm; COMP = co; DISP = di; ENTR = en;
      PUNTOS = pe.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })); RUTAS = ru; SENAE = se; SENAE_DET = sd;
      // capacidad institucional: centros, bodegas y direcciones en una sola lista. responsables.csv es aparte: sin ese archivo no se muestran nombres
      const resp = new Map(rs.map((r) => [r.id, r.responsable]));
      CENTROS.forEach((c) => Object.assign(c, { tipo: 'Centro de acopio', nombre: `Centro de acopio · ${c.ciudad}`, responsable: resp.get(c.id) || '' }));
      PUNTOS.forEach((p) => Object.assign(p, { responsable: resp.get(p.id) || '', _expI: expoTxt(p.exp_inund), _expM: expoTxt(p.exp_movma) }));
      CAP = [...CENTROS, ...[...PUNTOS].sort((a, b) => (b.tipo === 'Bodega') - (a.tipo === 'Bodega') || a.nombre.localeCompare(b.nombre, 'es'))];
      armarTerritorio();
      DPA.prov = prov; DPA.can = can; DPA.par = par;
      limites = {};
      provLayer = L.geoJSON(prov, { pane: 'dpa', interactive: false, style: { color: LIM(), weight: 1.6, opacity: 0.9, fill: false } }).addTo(map);
      iniciarInterfaz();
      crearCapa();
      capaRutas = L.layerGroup().addTo(map); capaPuntos = L.layerGroup().addTo(map);
      // capaBase: puntos del filtro territorial · capaExtra: orígenes y destinos de otras provincias del punto elegido
      capaBase = L.layerGroup().addTo(capaPuntos); capaExtra = L.layerGroup().addTo(capaPuntos);
      cambiarVista(); if (SOLO) verPais(false); else aHash();
    } catch (e) {
      console.error(e);
      $('loadingTxt').textContent = 'No se pudieron cargar los datos. Abra el mapa desde un servidor (GitHub Pages o «python -m http.server»).';
      return;
    }
    $('loading').classList.add('hide');
  }
  iniciar();
})();
