// Centros de Acopio · Fenómeno El Niño (MTDH)
// Mapa Leaflet estático. Datos: data/centros_acopio.geojson (scripts 04 y 05, a partir de la matriz
// Puntos_de_Donacion_2026_DPA_coordenadas.xlsx), data/transporte.csv, data/planificacion.csv y planificacion_items.csv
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
  const estado = { prov: '', can: '', par: '', txt: '', sel: null, poli: null, cat: 'Alimentos no perecibles' };
  // categorías de donación de la campaña «Juntos ante el Fenómeno de El Niño»
  const CATS = ['Agua', 'Alimentos no perecibles', 'Enseres del hogar', 'Artículos de aseo', 'Pañales', 'Vestimenta', 'Otros'];
  const COL_ING = '#454193', COL_EGR = '#E8890C', COL_STK = '#8C86D9';
  const DEMO = false; // ya no se usan datos ficticios
  let PUNTOS = [], RUTAS = [], SENAE = [], SENAE_DET = [], capaPuntos, capaBase, capaExtra, capaRutas, CENTROS = [], TRANS = [], PLAN = [], PITEMS = [], STOCK = [], TERR = [], ING = [], EGR = [], map, capa, limites, base, dibujo, herramienta, capaDpa;
  const DPA = {}; // provincias, cantones, parroquias (GeoJSON)
  const marcadores = new Map();

  // ---------------- mapa ----------------
  const BASES = {
    osm: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, crossOrigin: 'anonymous', attribution: '© colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }),
    // calles de Esri: sin clave (las teselas de Google Maps exigen clave de API y facturación)
    calles: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, crossOrigin: 'anonymous', attribution: 'Mapa base © Esri, HERE, Garmin, © colaboradores de OpenStreetMap' }),
    oscuro: () => L.layerGroup(['Base', 'Reference'].map((c) =>
      L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_${c}/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 19, maxNativeZoom: 16, crossOrigin: 'anonymous', attribution: 'Mapa base © Esri, HERE, Garmin, © colaboradores de OpenStreetMap' }))),
    sat: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, crossOrigin: 'anonymous', attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics' }),
  };
  const ATRIB = { osm: '© colaboradores de OpenStreetMap', calles: '© Esri, HERE, Garmin, © colaboradores de OpenStreetMap',
    oscuro: '© Esri, HERE, Garmin, © colaboradores de OpenStreetMap', sat: 'imágenes © Esri, Maxar, Earthstar Geographics' };
  // sobre el satélite y el mapa oscuro los límites van en morado claro para que contrasten
  let baseK = 'osm', provLayer;
  const fondoOsc = () => baseK === 'sat' || baseK === 'oscuro';
  const LIM = () => (fondoOsc() ? '#D9D3FF' : '#454193'), LIM2 = () => (fondoOsc() ? '#ECE9FF' : '#6d68b8');
  // centros de acopio [relleno, borde, interior]: en el mapa oscuro se invierten a amarillo
  const colPin = () => (baseK === 'oscuro' ? ['#FFC60A', '#FFFFFF', '#2B2770'] : ['#454193', '#FFC60A', '#FFFFFF']);
  function cambiarBase(k) {
    baseK = k; map.getContainer().classList.toggle('base-oscura', k === 'oscuro');
    if (base) map.removeLayer(base);
    base = BASES[k]().addTo(map);
    if (provLayer) { provLayer.setStyle({ color: LIM(), weight: fondoOsc() ? 2 : 1.6, opacity: fondoOsc() ? 1 : 0.9 }); pintarDpa(); pintarLeyenda(); }
  }

  function iniciarMapa() {
    map = L.map('map', { zoomControl: false, minZoom: 5 }).setView([-1.6, -78.6], 7);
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
    map.createPane('dpa'); map.getPane('dpa').style.zIndex = 420; map.getPane('dpa').style.pointerEvents = 'none';
    map.createPane('clic'); map.getPane('clic').style.zIndex = 405; // polígonos para filtrar desde el mapa
    // capas de amenaza: debajo de los límites y sin capturar el clic (el filtro por provincia sigue activo)
    [['amenaza', 380], ['advertencia', 395], ['crecida', 410]].forEach(([n, z]) => { const p = map.createPane(n); p.style.zIndex = z; p.style.pointerEvents = 'none'; });
    cambiarBase('osm');
    dibujo = L.featureGroup().addTo(map);
  }

  // ---------------- leyenda centrada ----------------
  let lgBody;
  function iniciarLeyenda() {
    const d = document.createElement('div');
    d.className = 'legend centro';
    d.innerHTML = '<div class="lg-h"><span>Leyenda</span><button title="Minimizar o expandir la leyenda">–</button></div><div class="lg-b"></div>';
    lgBody = d.querySelector('.lg-b');
    d.querySelector('.lg-h').onclick = () => {
      d.classList.toggle('min');
      d.querySelector('button').textContent = d.classList.contains('min') ? '+' : '–';
    };
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    document.querySelector('.escena').appendChild(d);
  }
  function pintarLeyenda() {
    const pin = (c, b) => `<span class="pt" style="background:${c};border:2.5px solid ${b};box-shadow:0 0 0 1px ${c}"></span>`;
    const fon = fondoOsc() ? '#3a3a42' : '#fff';
    // línea discontinua como SVG: se ve igual en pantalla y en el mapa descargado
    const linea = (c, g, d) => `border:0;background:${fon} url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="19" height="12"><rect x="1" y="1" width="17" height="10" fill="none" stroke="${c}" stroke-width="${g}" stroke-dasharray="${d}"/></svg>`)}')`;
    // primero la asistencia complementaria y luego los centros de acopio (cada grupo, solo si su capa está encendida)
    let h = '';
    if (capaPuntos && map.hasLayer(capaPuntos) && PUNTOS.length) {
      h += '<div class="lg-grupo"><h4>Asistencia complementaria MTDH</h4>' +
        [['ent', 'Punto de entrega'], ['ambos', 'Entrega y partida'], ['par', 'Partida (bodega)']].map(([c, t]) => `<div class="row"><span class="pt pt-${c}"></span>${t}</div>`).join('');
      const ln = capaRutas ? capaRutas.getLayers() : [];
      if (ln.some((l) => !l.options.dashArray)) h += '<div class="row"><span class="ln-ruta"></span>Ruta FedEx desde la bodega</div>';
      if (ln.some((l) => l.options.dashArray)) h += '<div class="row"><span class="ln-ruta kits"></span>Retiro adicional de kits</div>';
      h += '</div>';
    }
    if (capa && map.hasLayer(capa)) h += `<div class="lg-grupo"><h4>Centros de acopio</h4><div class="row">${pin(colPin()[0], colPin()[1])}Centro de acopio</div></div>`;
    h += `<div class="lg-grupo"><h4>Límites</h4><div class="row"><span class="sw" style="border:2px solid ${LIM()};background:${fon}"></span>Provincia</div>`;
    if (estado.prov) h += `<div class="row"><span class="sw" style="${linea(LIM(), 1.6, '4 3')}"></span>Cantón</div>`;
    if (estado.can) h += `<div class="row"><span class="sw" style="${linea(LIM2(), 1.2, '2 2')}"></span>Parroquia (DPA)</div>`;
    if (estado.poli) h += '<div class="row"><span class="sw" style="border:2px dashed #ED1C26;background:rgba(237,28,38,.08)"></span>Área seleccionada</div>';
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
  // territorios con datos (centros, planificación y transporte): alimentan los filtros
  function armarTerritorio() {
    TERR = [
      ...CENTROS.map((c) => ({ cod_prov: c.cod_prov, provincia_dpa: c.provincia_dpa, cod_canton: c.cod_canton, canton_dpa: c.canton_dpa,
        par: parKey(c), parroquia_dpa: c.parroquia_dpa, cod_poligono: c.cod_poligono })),
      ...PLAN.map((p) => ({ cod_prov: p.cod_prov, provincia_dpa: p.provincia_dpa, cod_canton: p.cod_canton, canton_dpa: p.canton_dpa,
        par: p.cod_parroquia, parroquia_dpa: p.parroquia_dpa, cod_poligono: p.cod_parroquia })),
      ...TRANS.map((r) => ({ cod_prov: r.cod_prov, provincia_dpa: r.provincia_dpa, cod_canton: r.cod_canton, canton_dpa: r.canton_dpa })),
      ...STOCK.map((r) => ({ cod_prov: r.cod_prov, provincia_dpa: r.provincia_dpa })),
    ];
  }
  // resumen de un polígono DPA para el tooltip del mapa (campo: cod_prov | cod_canton | par = código del polígono)
  function resumen(campo, k) {
    const c = CENTROS.filter((x) => (campo === 'par' ? x.cod_poligono : x[campo]) === k).length;
    const kits = sumaN(PLAN.filter((x) => (campo === 'par' ? x.cod_parroquia : x[campo]) === k), 'kits_planificados');
    const v = campo === 'par' ? [] : TRANS.filter((x) => x[campo] === k);
    const ops = sumaN(v, 'operativos');
    const partes = [c && `${nf.format(c)} centro(s) de acopio`, kits && `${nf.format(kits)} kits planificados`,
      v.length && `${nf.format(ops)} vehículo(s) operativo(s)`].filter(Boolean);
    return { hay: partes.length > 0, txt: partes.length ? partes.join('<br>') + '<br><i>clic para filtrar</i>' : 'Sin datos' };
  }
  // filtros que se aplican a transporte y planificación (provincia, cantón y polígono DPA de la parroquia)
  const enProvCan = (r) => (!estado.prov || r.cod_prov === estado.prov) && (!estado.can || r.cod_canton === estado.can);
  function planFiltrado() {
    const q = estado.par && TERR.find((x) => x.par === estado.par);
    return PLAN.filter((r) => enProvCan(r) && (!q || r.cod_parroquia === q.cod_poligono));
  }

  // ---------------- filtros ----------------
  function dentro(lat, lon, anillo) { // punto en polígono (ray casting)
    let s = false;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      const [yi, xi] = [anillo[i].lat, anillo[i].lng], [yj, xj] = [anillo[j].lat, anillo[j].lng];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) s = !s;
    }
    return s;
  }
  function filtrados() {
    const t = norm(estado.txt);
    const anillo = estado.poli && estado.poli.getLatLngs()[0];
    return CENTROS.filter((c) => (!estado.prov || c.cod_prov === estado.prov) && (!estado.can || c.cod_canton === estado.can) &&
      (!estado.par || parKey(c) === estado.par) &&
      (!t || norm([c.direccion, c.ciudad, c.parroquia_pdf, c.parroquia_dpa, c.canton_dpa, c.prov_distrito, c.provincia_dpa].join(' ')).includes(t)) &&
      (!anillo || dentro(c.lat, c.lon, anillo)));
  }
  function llenar(sel, pares, todos) {
    sel.innerHTML = `<option value="">${todos}</option>` +
      pares.sort((a, b) => a[1].localeCompare(b[1], 'es')).map(([v, t]) => `<option value="${esc(v)}">${esc(titulo(t))}</option>`).join('');
  }
  const unicos = (lista, kf, tf) => [...new Map(lista.map((c) => [kf(c), tf(c)])).entries()];
  function fijar(nivel, v) {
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
    resaltarSel(); pintarDpa(); actualizar(true);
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
      L.geoJSON(f, { pane: 'dpa', interactive: false, style: { color: '#FFB000', weight: 3.5, opacity: 1, fill: true, fillColor: '#FFB000', fillOpacity: 0.07 } }),
    ]).addTo(map);
  }

  // ---------------- filtros desde el mapa (clic en provincia → cantón → parroquia) ----------------
  function pintarDpa() {
    if (capaDpa) map.removeLayer(capaDpa);
    let feats, campo, nivel, estilo, cuenta;
    if (!estado.prov) {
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
          if (!n || herramienta?.enabled()) return;
          if (nivel !== 'par') return fijar(nivel, k);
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

  // ---------------- selección por polígono ----------------
  function iniciarDibujo() {
    const estilo = { color: '#ED1C26', weight: 2, dashArray: '6 4', fillColor: '#ED1C26', fillOpacity: 0.08 };
    L.drawLocal.draw.handlers.polygon.tooltip = { start: 'Clic para empezar el polígono.', cont: 'Clic para seguir dibujando.', end: 'Clic en el primer punto para cerrar.' };
    L.drawLocal.draw.handlers.rectangle.tooltip = { start: 'Clic y arrastre para dibujar el rectángulo.' };
    L.drawLocal.draw.handlers.simpleshape.tooltip = { end: 'Suelte el ratón para terminar.' };
    const activar = (H) => { herramienta?.disable(); herramienta = new H(map, { shapeOptions: estilo, showArea: false, allowIntersection: false }); herramienta.enable(); };
    $('btnPoli').onclick = () => activar(L.Draw.Polygon);
    $('btnRect').onclick = () => activar(L.Draw.Rectangle);
    map.on(L.Draw.Event.CREATED, (e) => {
      dibujo.clearLayers(); e.layer.addTo(dibujo); estado.poli = e.layer;
      $('btnQuitarPoli').disabled = false; actualizar(false); pintarNotaPoli();
    });
    $('btnQuitarPoli').onclick = quitarPoli;
  }
  function quitarPoli() {
    dibujo.clearLayers(); estado.poli = null; $('btnQuitarPoli').disabled = true; pintarNotaPoli(); actualizar(false);
  }
  function pintarNotaPoli() {
    $('notaPoli').innerHTML = estado.poli ? `<b>${nf.format(filtrados().length)}</b> centro(s) dentro del área dibujada.`
      : 'Dibuje un área para seleccionar los centros que contiene. Se combina con los filtros territoriales y la descarga.';
  }

  // ---------------- marcadores ----------------
  function icono(c, sel) {
    return L.divIcon({ className: 'mk' + (sel ? ' sel' : ''), html: '<i></i>',
      iconSize: [26, 26], iconAnchor: [13, 31], popupAnchor: [0, -28] });
  }
  const de = (regs, ns) => regs.filter((r) => ns.has(String(r.n_centro)));
  const actas = (regs) => new Set(regs.map((r) => r.n_acta).filter(Boolean)).size;
  // exposición a amenazas (script 15): categoría más alta a 200 m o menos del centro
  const expoTxt = (v) => (!v || v === 'Sin evaluar' ? 'Sin evaluar (zona no valorada en la capa)' : v === 'Sin susceptibilidad' ? 'No · sin susceptibilidad' : `Sí · susceptibilidad ${v.toLowerCase()}`);
  function filaExpo(nombre, v, k) {
    const c = CAPAS[k].cats.find((x) => x[1] === v);
    return `<tr><td>${nombre}</td><td>${c ? `<span class="sw-exp" style="background:${c[2]}"></span>` : ''}${esc(expoTxt(v))}</td></tr>`;
  }
  function popup(c) {
    const fila = (k, v) => (v !== '' && v != null ? `<tr><td>${k}</td><td>${esc(v)}</td></tr>` : '');
    const dest = `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}`;
    const ns = new Set([String(c.n)]);
    const ing = de(ING, ns), egr = de(EGR, ns);
    const u = (r) => r.reduce((s, x) => s + (Number(x.cantidad) || 0), 0);
    const regTxt = (r) => (r.length ? `${nf.format(u(r))} unidades · ${actas(r)} acta(s)${DEMO ? ' (ficticio)' : ''}` : '0 unidades · 0 actas');
    return `<div class="pop"><h3>Centro de acopio · ${esc(c.ciudad)}</h3>
      <p class="sub3">N.º ${c.n}</p>
      <table>${fila('Provincia', titulo(c.provincia_dpa))}${fila('Cantón', titulo(c.canton_dpa))}
      ${fila('Parroquia', `${titulo(c.parroquia_dpa)} (${(c.tipo_parroquia || '').toLowerCase()})`)}${fila('Provincia / distrito', c.prov_distrito)}
      ${fila('Dirección', c.direccion)}${fila('Días de atención', c.dias_atencion)}${fila('Horario', c.horario)}
      ${fila('Ingresos', regTxt(ing))}${fila('Egresos', regTxt(egr))}
      ${fila('Stock', ing.length || egr.length ? `${nf.format(u(ing) - u(egr))} unidades (ingresos − egresos)` : '0 unidades')}
      <tr class="sec"><td colspan="2">Exposición a amenazas (hasta 200 m)</td></tr>
      ${filaExpo('Inundaciones', c.exp_inund, 'inundaciones')}${filaExpo('Movimientos en masa', c.exp_movma, 'movmasa')}</table>
      <div class="acciones"><a class="a1" href="${dest}" target="_blank" rel="noopener">Cómo llegar</a></div></div>`;
  }
  // capa de puntos: agrupada (markercluster) o simple
  function crearCapa() {
    const vis = capa && map.hasLayer(capa);
    if (capa) map.removeLayer(capa);
    capa = L.markerClusterGroup ? L.markerClusterGroup({ maxClusterRadius: 45, showCoverageOnHover: false, spiderfyOnMaxZoom: true,
        iconCreateFunction: (cl) => {
          const n = cl.getChildCount();
          return L.divIcon({ html: `<div><span>${n}</span></div>`, className: 'cl-mtdh' + (n >= 5 ? ' g' : ''), iconSize: n >= 5 ? [44, 44] : [36, 36] });
        } })
      : L.layerGroup();
    if (vis !== false && $('cCentros').checked) capa.addTo(map);
  }
  function pintarPuntos(ajustar) {
    capa.clearLayers(); marcadores.clear();
    const lista = filtrados();
    const ms = lista.map((c) => {
      const m = L.marker([c.lat, c.lon], { icon: icono(c, estado.sel === c.n), riseOnHover: true, title: `${c.ciudad} – ${c.direccion}` })
        .bindPopup(() => popup(c), { maxWidth: 340 })
        .on('click', () => seleccionar(c.n, false));
      marcadores.set(c.n, m); return m;
    });
    if (capa.addLayers) capa.addLayers(ms); else ms.forEach((m) => m.addTo(capa));
    $('nCentros').textContent = nf.format(lista.length);
    if (ajustar) {
      const filtro = estado.prov || estado.can || estado.par || estado.txt;
      // margen para que el área no quede debajo de los paneles abiertos
      const b = document.body.classList, w = (s) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(s)) || 0;
      const izq = b.contains('panel-abierto') && innerWidth >= 760 ? w('--w-izq') : 0, der = b.contains('info-abierta') && innerWidth >= 760 ? w('--w-der') : 0;
      const op = { paddingTopLeft: [izq + 20, 20], paddingBottomRight: [der + 20, 60], duration: 0.6 };
      if (limites.sel && !estado.txt) map.flyToBounds(limites.sel.getBounds(), op);
      else if (lista.length && filtro) map.flyToBounds(L.latLngBounds(lista.map((c) => [c.lat, c.lon])).pad(0.25), { ...op, maxZoom: 15 });
      else if (!filtro) map.flyTo([-1.6, -78.6], 7, { duration: 0.6 });
    }
  }
  function seleccionar(n, volar = true) {
    const prev = estado.sel; estado.sel = n;
    $('rDes').value = String(n); $('rDesTxt').hidden = true; $('rError').textContent = ''; // el centro elegido queda como destino de la ruta
    for (const k of [prev, n]) {
      const m = marcadores.get(k); const c = CENTROS.find((x) => x.n === k);
      if (m && c) m.setIcon(icono(c, k === n));
    }
    document.querySelectorAll('.it').forEach((e) => e.classList.toggle('sel', Number(e.dataset.n) === n));
    if (volar) {
      const m = marcadores.get(n); if (!m) return;
      if (!map.hasLayer(capa)) { $('cCentros').checked = true; capa.addTo(map); pintarLeyenda(); }
      if (capa.zoomToShowLayer && map.getZoom() < 15) {
        map.flyTo(m.getLatLng(), 16, { duration: 0.6 });
        map.once('moveend', () => marcadores.get(n) === m && capa.zoomToShowLayer(m, () => m.openPopup())); // si se limpió el filtro en el camino, no hace nada
      } else if (capa.zoomToShowLayer) capa.zoomToShowLayer(m, () => m.openPopup());
      else { map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 16), { duration: 0.6 }); map.once('moveend', () => m.openPopup()); }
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
    if (estado.poli) $('ambito').innerHTML += '<small>· dentro del área dibujada</small>';

    // indicadores grandes: centros, vehículos OPERATIVOS y kits planificados (según el filtro)
    const ns = new Set(lista.map((c) => String(c.n)));
    const ing = de(ING, ns), egr = de(EGR, ns);
    const tr = TRANS.filter(enProvCan), pl = planFiltrado();
    const veh = (t) => tr.filter((r) => tipo(r) === t);
    $('kpis').innerHTML =
      `<div class="kpi"><span class="kpi-v">${nf.format(lista.length)}</span><span class="kpi-l">Centros de acopio</span></div>` +
      `<div class="kpi k2"><span class="kpi-v">${nf.format(sumaN(pl, 'kits_planificados'))}</span><span class="kpi-l">Kits planificados a entregar</span></div>` +
      `<div class="kpi k3"><span class="kpi-v">${nf.format(sumaN(veh('camioneta'), 'operativos'))}</span><span class="kpi-l">Camionetas operativas</span></div>` +
      `<div class="kpi k3 k5"><span class="kpi-v">${nf.format(sumaN(veh('camion'), 'operativos'))}</span><span class="kpi-l">Camiones operativos</span></div>` +
      `<div class="kpi k6"><span class="kpi-v">${nf.format(sumaN(STOCK.filter((r) => !estado.prov || r.cod_prov === estado.prov), 'stock_disponible'))}</span><span class="kpi-l">Kits de vestimenta en stock</span></div>` +
      `<div class="kpi k6"><span class="kpi-v">${nf.format(SENAE.filter((r) => !estado.prov || r.cod_prov === estado.prov).reduce((s, r) => s + (Number(r.cantidad) || 0), 0))}</span><span class="kpi-l">Asistencia complementaria (cantidad registrada)</span></div>`;

    pintarTransporte(tr);
    pintarSenae();
    pintarPlan(pl);
    pintarMovimientos(ing, egr);
    pintarStock();

    // barras: por provincia (nacional) o por cantón (con provincia elegida)
    const porCanton = !!estado.prov;
    const base = porCanton ? CENTROS.filter((c) => c.cod_prov === estado.prov) : CENTROS;
    const cuenta = new Map();
    base.forEach((c) => {
      const k = porCanton ? c.cod_canton : c.cod_prov;
      const e = cuenta.get(k) || { n: 0, nom: porCanton ? c.canton_dpa : c.provincia_dpa };
      e.n++; cuenta.set(k, e);
    });
    const max = Math.max(...[...cuenta.values()].map((e) => e.n));
    const activo = porCanton ? estado.can : estado.prov;
    $('titBarras').textContent = porCanton ? 'Centros por cantón' : 'Centros por provincia';
    $('totBarras').textContent = `Total: ${nf.format(base.length)}`;
    $('barras').innerHTML = [...cuenta.entries()].sort((a, b) => b[1].n - a[1].n || a[1].nom.localeCompare(b[1].nom, 'es')).map(([k, e]) =>
      `<div class="bar${k === activo ? ' sel' : ''}" data-k="${k}" title="Filtrar ${esc(titulo(e.nom))}"><span class="lb">${esc(titulo(e.nom))}</span>` +
      `<span class="tr"><span class="fl" style="width:${(100 * e.n) / max}%;background:${!activo || k === activo ? '#454193' : '#cfccf1'}"></span></span><span class="vl">${e.n}</span></div>`).join('');
    document.querySelectorAll('#barras .bar').forEach((b) => (b.onclick = () => {
      if (porCanton) fijar('can', b.dataset.k === estado.can ? '' : b.dataset.k);
      else fijar('prov', b.dataset.k === estado.prov ? '' : b.dataset.k);
    }));

    // listado
    $('totLista').textContent = `Total: ${nf.format(lista.length)}`;
    $('lista').innerHTML = lista.length ? lista.map((c) =>
      `<div class="it${c.n === estado.sel ? ' sel' : ''}" data-n="${c.n}"><b>${c.n}. ${esc(c.ciudad)}</b>` +
        `<small>${esc(c.direccion)}<br>${esc(c.dias_atencion)} · ${esc(c.horario)}</small></div>`).join('')
      : '<p class="empty">No hay centros con ese filtro.</p>';
    document.querySelectorAll('#lista .it').forEach((e) => (e.onclick = () => seleccionar(Number(e.dataset.n))));
  }

  // ---------------- transporte: disponibles, operativos y no operativos ----------------
  const fecha = (s) => (s ? s.split('-').reverse().join('/') : '');
  function pintarTransporte(tr) {
    const corte = fecha(TRANS[0]?.fecha_corte);
    if (!tr.length) {
      $('transporte').innerHTML = `<p class="porlevantar">Transporte: sin reporte para este territorio${corte ? ` (corte ${corte})` : ''}.</p>`;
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

  // ---------------- planificación de entregas del MTDH (kits e ítems) ----------------
  function pintarPlan(pl) {
    const kits = sumaN(pl, 'kits_planificados');
    $('totPlan').textContent = `Total: ${nf.format(kits)}`;
    if (!pl.length) {
      $('plan').innerHTML = '<p class="empty">Sin kits planificados en este territorio.</p>';
      $('planItems').innerHTML = '<p class="empty">Sin ítems planificados en este territorio.</p>';
      return;
    }
    // barras: por provincia (nacional), por cantón (provincia elegida) o por parroquia y sector (cantón elegido)
    const nivel = estado.can ? 'par' : estado.prov ? 'can' : 'prov';
    const g = new Map();
    pl.forEach((r) => {
      const k = nivel === 'prov' ? r.cod_prov : nivel === 'can' ? r.cod_canton : r.id;
      const nom = nivel === 'prov' ? titulo(r.provincia_dpa) : nivel === 'can' ? titulo(r.canton_dpa) : r.sector;
      const e = g.get(k) || { nom, n: 0 }; e.n += Number(r.kits_planificados) || 0; g.set(k, e);
    });
    const max = Math.max(...[...g.values()].map((e) => e.n), 1);
    $('titPlan').textContent = `Planificación: kits ${nivel === 'prov' ? 'por provincia' : nivel === 'can' ? 'por cantón' : 'a entregar'}`;
    $('plan').innerHTML =
      `<div class="mov-tot uno"><div><b>${nf.format(kits)}</b><span>Kits planificados</span></div></div>` +
      [...g.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, e]) =>
        `<div class="bar${nivel !== 'par' ? '' : ' fija'}" data-k="${esc(k)}" title="${esc(e.nom)}: ${nf.format(e.n)} kits"><span class="lb">${esc(e.nom)}</span>` +
        `<span class="tr"><span class="fl" style="width:${(100 * e.n) / max}%;background:#E0A800"></span></span><span class="vl">${nf.format(e.n)}</span></div>`).join('') +
      `<p class="note">Entrega planificada por el MTDH · ${fecha(pl[0].fecha_planificada)}</p>`;
    document.querySelectorAll('#plan .bar:not(.fija)').forEach((b) => (b.onclick = () => fijar(nivel, b.dataset.k)));

    // ítems o artículos planificados (por ahora, agua)
    const ids = new Set(pl.map((r) => r.id));
    const its = PITEMS.filter((i) => ids.has(i.id_plan));
    const porItem = new Map();
    its.forEach((i) => {
      const k = `${i.item}|${i.unidad}`;
      const e = porItem.get(k) || { item: i.item, unidad: i.unidad, n: 0, lugares: [] };
      const p = pl.find((r) => r.id === i.id_plan);
      e.n += Number(i.cantidad) || 0; e.lugares.push(`${p.sector}: ${nf.format(Number(i.cantidad) || 0)}`);
      porItem.set(k, e);
    });
    $('planItems').innerHTML = porItem.size
      ? '<div class="mov-tot items">' + [...porItem.values()].map((e) =>
        `<div title="${esc(e.lugares.join('\n'))}"><b>${nf.format(e.n)}</b><span>${esc(e.item)}</span><small>${esc(e.unidad.toLowerCase())}</small></div>`).join('') + '</div>' +
        [...porItem.values()].map((e) => `<p class="note">${esc(e.item)} en ${e.lugares.map(esc).join(' · ')} ${esc(e.unidad.toLowerCase())}</p>`).join('')
      : '<p class="empty">Sin ítems planificados en este territorio.</p>';
  }

  // ---------------- ingresos y egresos por categoría (barras verticales) y por artículo ----------------
  const CORTO = { 'Alimentos no perecibles': 'Alimentos', 'Enseres del hogar': 'Enseres', 'Artículos de aseo': 'Aseo' };
  const fmtC = (v) => (v >= 10000 ? `${nf.format(Math.round(v / 1000))} mil` : nf.format(v));
  function sumar(regs, campo) {
    const m = new Map();
    regs.forEach((r) => m.set(r[campo] || 'Otros', (m.get(r[campo] || 'Otros') || 0) + (Number(r.cantidad) || 0)));
    return m;
  }
  function pintarMovimientos(ing, egr) {
    const demo = DEMO ? '<p class="demo">DATOS FICTICIOS de demostración: aún no hay registros reales de ingresos y egresos.</p>' : '';
    const vacio = !ing.length && !egr.length; // sin registros: todo en 0
    const si = sumar(ing, 'categoria'), se = sumar(egr, 'categoria');
    // stock de kits reportado por provincia (hoy: vestimenta), como categoría propia
    const stk = new Map();
    STOCK.filter((r) => !estado.prov || r.cod_prov === estado.prov)
      .forEach((r) => stk.set(r.tipo_kit, (stk.get(r.tipo_kit) || 0) + (Number(r.stock_disponible) || 0)));
    const cats = vacio ? CATS.filter((c) => c !== 'Otros' || stk.get(c)) : CATS.filter((c) => si.get(c) || se.get(c) || stk.get(c));
    const max = Math.max(...cats.map((c) => Math.max(si.get(c) || 0, se.get(c) || 0, stk.get(c) || 0)), 1);
    const tI = ing.reduce((s, r) => s + (Number(r.cantidad) || 0), 0), tE = egr.reduce((s, r) => s + (Number(r.cantidad) || 0), 0);
    const tS = [...stk.values()].reduce((s, v) => s + v, 0);
    const col = (v, color) => `<span class="vb-col"><em>${fmtC(v)}</em><span style="height:${(100 * v) / max}%;background:${color}"></span></span>`;
    $('movCat').innerHTML = demo +
      `<div class="mov-tot"><div><b>${nf.format(tI)}</b><span><i style="background:${COL_ING}"></i>Ingresos (unidades)</span><small>${nf.format(actas(ing))} actas</small></div>` +
      `<div><b>${nf.format(tE)}</b><span><i style="background:${COL_EGR}"></i>Egresos (unidades)</span><small>${nf.format(actas(egr))} actas</small></div>` +
      `<div><b>${nf.format(tI - tE + tS)}</b><span><i style="background:${COL_STK}"></i>En stock</span><small>ingresos − egresos${tS ? ` + ${nf.format(tS)} kits de ${[...stk.keys()].join(', ').toLowerCase()}` : ''}</small></div></div>` +
      '<div class="vbars" role="list">' + cats.map((c) => {
        const a = si.get(c) || 0, b = se.get(c) || 0, s = stk.get(c) || 0;
        return `<div class="vb" role="listitem" title="${esc(c)}\nIngresos: ${nf.format(a)} u.\nEgresos: ${nf.format(b)} u.${s ? `\nStock reportado: ${nf.format(s)} kits` : ''}">` +
          `<span class="vb-par">${s && !a && !b ? col(s, COL_STK) : col(a, COL_ING) + col(b, COL_EGR) + (s ? col(s, COL_STK) : '')}</span>` +
          `<span class="vb-lb">${esc(CORTO[c] || c)}</span></div>`;
      }).join('') + '</div>';
  }

  // ---------------- stock de kits por provincia (p. ej. vestimenta) ----------------
  function pintarStock() {
    const st = STOCK.filter((r) => !estado.prov || r.cod_prov === estado.prov);
    const total = sumaN(st, 'stock_disponible');
    const tipos = [...new Set(STOCK.map((r) => r.tipo_kit))];
    $('titStock').textContent = `Stock de kits${tipos.length === 1 ? ` de ${tipos[0].toLowerCase()}` : ''}`;
    $('totStock').textContent = `Total: ${nf.format(total)}`;
    if (!st.length) { $('stock').innerHTML = '<p class="empty">Sin dato de stock para este territorio.</p>'; return; }
    const corte = `${fecha(STOCK[0].fecha_corte)}${STOCK[0].hora_corte ? ` · ${STOCK[0].hora_corte}` : ''}`;
    const envio = st.filter((r) => norm(r.estado_stock) !== 'disponible');
    let h = `<div class="mov-tot"><div><b>${nf.format(total)}</b><span>Kits en stock</span></div>` +
      `<div><b>${nf.format(st.filter((r) => norm(r.estado_stock) === 'disponible').length)}</b><span>Provincias con stock</span></div>` +
      `<div><b>${nf.format(envio.length)}</b><span>En proceso de envío</span></div></div>`;
    if (estado.prov) {
      h += st.map((r) => `<p class="note"><b>${esc(titulo(r.provincia_dpa))}</b> · ${esc(r.tipo_kit)}: ${nf.format(Number(r.stock_disponible) || 0)} kits · ${esc(r.estado_stock)}</p>`).join('');
      if (estado.can) h += '<p class="note">El stock se reporta por provincia.</p>';
    } else {
      const max = Math.max(...st.map((r) => Number(r.stock_disponible) || 0), 1);
      h += [...st].sort((a, b) => b.stock_disponible - a.stock_disponible || a.provincia_dpa.localeCompare(b.provincia_dpa, 'es')).map((r) => {
        const n = Number(r.stock_disponible) || 0, env = norm(r.estado_stock) !== 'disponible';
        return `<div class="bar" data-k="${esc(r.cod_prov)}" title="${esc(titulo(r.provincia_dpa))}: ${nf.format(n)} kits · ${esc(r.estado_stock)}"><span class="lb">${esc(titulo(r.provincia_dpa))}</span>` +
          `<span class="tr"><span class="fl" style="width:${(100 * n) / max}%;background:#8C86D9"></span></span><span class="vl">${env ? '<small class="envio">en envío</small>' : nf.format(n)}</span></div>`;
      }).join('');
    }
    $('stock').innerHTML = h + `<p class="note">Stock reportado por provincia · corte ${corte}</p>`;
    document.querySelectorAll('#stock .bar').forEach((b) => (b.onclick = () => fijar('prov', b.dataset.k)));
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
    if (p.tipo !== 'Bodega' && prov.length) h += `<table><tr class="sec"><td colspan="2">Artículos SENAE de la provincia (cantidad registrada)</td></tr></table>${tablaSenae(prov)}`;
    if (sale.length) h += `<table><tr class="sec"><td colspan="2">Carga que se retira aquí (cantidad registrada)</td></tr></table>${tablaSenae(sale)}`;
    const q = `${p.lat},${p.lon}`;
    return h + `<div class="acciones"><a class="a2" href="https://www.google.com/maps?q=${q}" target="_blank" rel="noopener">Ver mapa</a>` +
      `<a class="a1" href="https://www.google.com/maps/dir/?api=1&destination=${q}" target="_blank" rel="noopener">Cómo llegar</a></div></div>`;
  }
  let rendPuntos;
  const mkPunto = new Map(), mkExtra = new Map(); // id del punto -> marcador
  const enFiltro = (p) => !estado.prov || p.cod_prov === estado.prov;
  function marcadorPunto(p) {
    rendPuntos ||= L.svg({ pane: 'puntos' });
    return L.circleMarker([p.lat, p.lon], { ...estiloPunto(p), renderer: rendPuntos })
      .bindTooltip(`${esc(p.nombre)}<br><i>${esc(p.rol)}</i>`, { className: 'tt', direction: 'top', offset: [0, -6] })
      .bindPopup(() => popupPunto(p), { maxWidth: 330, minWidth: 270 })
      .on('popupopen', () => { rutaDe = p.id; pintarRutas(); pintarLeyenda(); });
  }
  function pintarPuntosEntrega() {
    if (!capaBase) return;
    capaBase.clearLayers(); mkPunto.clear();
    const lista = PUNTOS.filter(enFiltro);
    // las bodegas encima de las direcciones provinciales
    [...lista].sort((a, b) => (a.tipo === 'Bodega') - (b.tipo === 'Bodega')).forEach((p) => mkPunto.set(p.id, marcadorPunto(p).addTo(capaBase)));
    $('nPuntos').textContent = nf.format(lista.length);
  }
  // abre un punto desde el panel derecho
  function abrirPunto(id) {
    const m = mkPunto.get(id) || mkExtra.get(id); if (!m) return;
    if (!$('cPuntos').checked) { $('cPuntos').checked = true; capaPuntos.addTo(map); }
    map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 9), { duration: 0.6 });
    map.once('moveend', () => m.openPopup());
  }
  // rutas FedEx: curva (como la ruta de un avión) del punto de partida al de entrega; no es el recorrido por carretera
  function curva(a, b, n = 40) {
    const [y1, x1] = a, [y2, x2] = b, dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
    if (d < 1e-6) return [a, b];
    const k = Math.min(0.22 * d, 0.9), cx = (x1 + x2) / 2 - (dy / d) * k, cy = (y1 + y2) / 2 + (dx / d) * k; // arco hacia la izquierda del sentido de viaje
    return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * y1 + 2 * u * t * cy + t * t * y2, u * u * x1 + 2 * u * t * cx + t * t * x2]; });
  }
  // solo las rutas del punto elegido (clic): quedan al cerrar la ventana; cambian con otro punto y se quitan con «Limpiar filtros»
  let rendRutas, rutaDe = '';
  function pintarRutas() {
    if (!capaRutas) return;
    rendRutas ||= L.svg({ pane: 'rutas' });
    capaRutas.clearLayers();
    const P = new Map(PUNTOS.map((p) => [p.id, p]));
    const usados = new Set();
    if (rutaDe && P.has(rutaDe)) usados.add(rutaDe);
    const linea = (o, d, r, kits) => {
      const a = P.get(o), b = P.get(d); if (!a || !b) return;
      usados.add(o); usados.add(d);
      L.polyline(curva([a.lat, a.lon], [b.lat, b.lon]), { pane: 'rutas', renderer: rendRutas, color: kits ? '#D6168B' : '#00796B', weight: kits ? 2 : 2.4,
        opacity: 0.85, dashArray: kits ? '5 5' : null, lineCap: 'round' })
        .bindTooltip(`<b>${esc(r.ruta)}</b><br>${kits ? `Retiro adicional de kits en ${esc(nomPunto(o))}` : `Sale de ${esc(nomPunto(o))} el ${fCorta(r.fecha_partida)}`}` +
          `<br>Llega a ${esc(nomPunto(d))} el ${fCorta(r.fecha_entrega)} · ${esc(r.vehiculo)}`, { sticky: true, className: 'tt' })
        .addTo(capaRutas);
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
      cats: [['Crecida', 'Zona de crecida (posible inundación)', CRECIDA], ['Muy Alto', 'Nivel muy alto', '#E30713'], ['Alto', 'Nivel alto', '#F8931F'], ['Medio', 'Nivel medio', '#FFE500']],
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
    $('rOri').innerHTML = `<option value="yo">Mi ubicación</option>${otro}<optgroup label="Centros de acopio">${ops}</optgroup>`;
    $('rDes').innerHTML = `<option value="">Elija el destino</option>${otro}<optgroup label="Centros de acopio">${ops}</optgroup>`;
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
      const c = CENTROS.find((x) => String(x.n) === v); return c ? `${c.lat},${c.lon}` : '';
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
    for (const pane of panes) {
      if (['markerPane', 'shadowPane', 'tooltipPane', 'popupPane', 'clic', 'ubicacion'].some((n) => map.getPane(n) === pane)) continue;
      for (const el of pane.querySelectorAll('img, canvas, svg')) {
        if (el.tagName === 'IMG') {
          if (!el.complete || !el.naturalWidth) continue;
          const [x, y, w, h] = pos(el);
          ctx.globalAlpha = Number(getComputedStyle(el).opacity);
          if (el.classList.contains('leaflet-tile')) ctx.drawImage(el, Math.floor(x), Math.floor(y), Math.ceil(w) + 1, Math.ceil(h) + 1); else ctx.drawImage(el, x, y, w, h);
          ctx.globalAlpha = 1;
        } else if (el.tagName === 'CANVAS') { if (el.width) ctx.drawImage(el, ...pos(el)); } else {
          const c = el.cloneNode(true); c.removeAttribute('style');
          const ray = c.querySelectorAll('.crecida-rayado');
          if (ray.length) { c.insertBefore($('rayado-crecida').closest('defs').cloneNode(true), c.firstChild); ray.forEach((p) => p.setAttribute('fill', 'url(#rayado-crecida)')); }
          const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)], { type: 'image/svg+xml' }));
          try { ctx.drawImage(await cargarImg(url), ...pos(el)); } finally { URL.revokeObjectURL(url); }
        }
      }
    }
    // centros de acopio y agrupaciones
    const [relleno, borde, dentroC] = colPin();
    map.getPane('markerPane').querySelectorAll('.mk, .cl-mtdh').forEach((m) => {
      const [x, y, w, h] = pos(m), cx = x + w / 2, cy = y + h / 2;
      ctx.save(); ctx.translate(cx, cy);
      if (m.classList.contains('mk')) {
        const r = (m.classList.contains('sel') ? 16 : 13) * S - 1.25 * S;
        ctx.rotate(-Math.PI / 4); ctx.beginPath(); ctx.arc(0, 0, r, Math.PI, Math.PI / 2); ctx.lineTo(-r, r); ctx.closePath();
        if (m.classList.contains('sel')) { ctx.lineWidth = 8 * S; ctx.strokeStyle = '#ED1C26'; ctx.stroke(); }
        ctx.fillStyle = relleno; ctx.fill(); ctx.lineWidth = 2.5 * S; ctx.strokeStyle = borde; ctx.stroke();
        ctx.rotate(Math.PI / 4); ctx.fillStyle = dentroC; ctx.fillRect(-4.5 * S, -4.5 * S, 9 * S, 9 * S);
      } else {
        const r = (m.classList.contains('g') ? 17 : 14) * S;
        ctx.globalAlpha = 0.25; ctx.fillStyle = relleno; ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(0, 0, r - 1.25 * S, 0, 7); ctx.fill(); ctx.lineWidth = 2.5 * S; ctx.strokeStyle = borde; ctx.stroke();
        ctx.fillStyle = dentroC; ctx.font = `800 ${12 * S}px Montserrat, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(m.textContent.trim(), 0, 0.5 * S);
      }
      ctx.restore();
    });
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
        (t) => { t.classList.remove('min'); t.querySelector('button').remove(); });
      const altoIzq = Mh + cLeg.height;
      // indicadores: los bloques del panel derecho que alcanzan en la altura del mapa (sin el listado)
      const cPan = await foto($('panelDer'), `width:${AN}px;height:auto;overflow:visible;border:0;box-shadow:none;`, (t) => {
        t.querySelector('#lista').closest('.card').remove();
        while (t.children.length > 3 && t.offsetHeight > altoIzq / S) t.lastElementChild.remove();
      });
      const W = Mw + cPan.width, bodyH = Math.max(altoIzq, cPan.height), headH = 62 * S;
      const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
      const activas = Object.entries(CAPAS).filter(([k]) => capaOn(k)).map(([k, d]) => {
        const p = k === 'advertencia' && d.datos.features[0].properties;
        return p ? `${d.fuente} n.º ${p.no} (vigencia: ${fechaHora(p.start)} – ${fechaHora(p.end)}${vencida(p) ? ', VENCIDA' : ''})` : d.fuente;
      });
      const pie = [`Fuentes: MTDH, Puntos de Donación 2026, transporte, planificación y stock de kits (corte 11/12/2026); matriz de movilización y registro de bienes (corte 14/12/2026); DPA 2026, Ministerio de Gobierno (MDG)${activas.length ? `; ${activas.join('; ')}` : ''}. Mapa base: ${ATRIB[baseK]}.`,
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

      const nombre = `mapa_centros_acopio_${norm($('ambito').firstChild.textContent).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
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

  function actualizar(ajustar) { pintarPuntos(ajustar); pintarPuntosEntrega(); pintarRutas(); pintarPanel(); pintarLeyenda(); if (estado.poli) pintarNotaPoli(); }

  // ---------------- descarga Excel (formato de la matriz PUNTOS_DONACION) ----------------
  const MORADO = 'FF8C79B8', AZUL = 'FF454193', VERDE = 'FF2E7D32', NARANJA = 'FFB45309';
  const GRUPOS = [ // [título, color, columnas: [encabezado, clave, ancho]]
    ['Centro de acopio', MORADO, [['N.º', 'n', 5], ['Provincia / Distrito', 'prov_distrito', 24], ['Ciudad', 'ciudad', 16]]],
    ['DPA 2026 – MDG', AZUL, [['Cód. provincia', 'cod_prov', 9], ['Provincia', 'provincia_dpa', 20], ['Cód. cantón', 'cod_canton', 9], ['Cantón', 'canton_dpa', 20],
      ['Cód. parroquia', 'cod_parroquia', 10], ['Parroquia', 'parroquia_dpa', 22], ['Tipo de parroquia', 'tipo_parroquia', 16]]],
    ['Ubicación', VERDE, [['Dirección', 'direccion', 44], ['Latitud', 'lat', 11], ['Longitud', 'lon', 11], ['Google Maps', '_gmaps', 13]]],
    ['Atención', MORADO, [['Días de atención', 'dias_atencion', 28], ['Horario', 'horario', 13]]],
    ['Exposición a amenazas (hasta 200 m)', NARANJA, [['Inundaciones', '_expI', 26], ['Movimientos en masa', '_expM', 26]]],
  ];
  async function descargarExcel() {
    const lista = filtrados();
    if (!lista.length && !STOCK.some((r) => !estado.prov || r.cod_prov === estado.prov) && !TRANS.some(enProvCan) && !SENAE_DET.some((r) => !estado.prov || r.cod_prov === estado.prov)) { alert('No hay datos con el filtro actual.'); return; }
    const btn = $('btnXlsx'); btn.disabled = true;
    try {
      const wb = new ExcelJS.Workbook(); wb.creator = 'DGID – SGDE – MTDH';
      const ws = wb.addWorksheet('PUNTOS_DONACION', { views: [{ showGridLines: false }] });
      const cols = GRUPOS.flatMap((g) => g[2]);
      const ncol = cols.length;
      const borde = { style: 'thin', color: { argb: 'FFB9A9DA' } };
      const bordes = { top: borde, left: borde, bottom: borde, right: borde };
      ws.getCell(1, 1).value = 'Puntos de Donación 2026 – Ministerio de Trabajo y Desarrollo Humano';
      ws.getCell(1, 1).font = { name: 'Arial', size: 14, bold: true, color: { argb: AZUL } };
      const amb = $('ambito').innerText.split(/\n+/).map((s) => s.replace(/^·\s*/, '').trim()).filter(Boolean).join(' · ');
      ws.getCell(2, 1).value = `Fuentes: Puntos de Donación 2026 (MTDH); codificación DPA 2026 (MDG). Coordenadas WGS84 (EPSG:4326). Selección: ${amb}${estado.txt ? ` · búsqueda «${estado.txt}»` : ''}. Descargado: ${new Date().toLocaleDateString('es-EC')}.`;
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
          let v = c[k];
          // enlace a Google Maps armado con la coordenada publicada
          if (k === '_gmaps') v = { text: 'Ver en Google Maps', hyperlink: `https://www.google.com/maps?q=${c.lat},${c.lon}` };
          if (k === 'lat' || k === 'lon') { cell.numFmt = '0.000000'; v = Number(v); }
          if (k === 'n') v = Number(v);
          cell.value = v ?? '';
          cell.font = { name: 'Arial', size: 10, ...(k === '_gmaps' ? { color: { argb: 'FF0563C1' }, underline: true } : {}) };
          cell.alignment = { horizontal: k === 'direccion' ? 'left' : 'center', vertical: 'middle', wrapText: true };
          cell.border = bordes;
          if (k === 'provincia_dpa') { cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF4B2A84' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEE9F6' } }; }
        });
        ws.getRow(r).height = 30;
      });
      ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + lista.length, column: ncol } };

      // hojas de registros: INGRESOS y EGRESOS (una fila por bien y acta) de los centros descargados
      const porN = new Map(lista.map((c) => [String(c.n), c]));
      const colsCentro = [['N.º centro', 'n_centro', 9], ['Provincia', '_prov', 16], ['Cantón', '_can', 18], ['Ciudad', '_ciu', 16]];
      const bienes = [['Frente (ENOS / Campaña)', 'frente', 14], ['Categoría', 'categoria', 20], ['Artículo', 'articulo', 26],
        ['Presentación o talla', 'presentacion', 16], ['Cantidad', 'cantidad', 10], ['Unidad', 'unidad', 12]];
      const hojas = [
        ['INGRESOS', ING, [...colsCentro,['Fecha de ingreso', 'fecha', 13], ...bienes, ['Origen / donante', 'origen', 26], ['N.º de acta de ingreso', 'n_acta', 16], ['Observación', 'observacion', 30]]],
        ['EGRESOS', EGR, [...colsCentro,['Fecha de egreso', 'fecha', 13], ...bienes, ['Destino (lugar, albergue o comunidad)', 'destino', 28],
          ['Beneficiarios (n.º de familias)', 'beneficiarios', 14], ['N.º de acta de entrega / egreso', 'n_acta', 16], ['Observación', 'observacion', 30]]],
      ];
      // por ahora no hay ingresos ni egresos: esas hojas no se descargan (cambiar a true cuando haya registros)
      const CON_REGISTROS = false;
      for (const [nombre, regs, cm] of CON_REGISTROS ? hojas : []) {
        const wm = wb.addWorksheet(nombre, { views: [{ showGridLines: false }] });
        cm.forEach(([h, , w], j) => {
          const cell = wm.getCell(1, j + 1); cell.value = h; wm.getColumn(j + 1).width = w;
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: nombre === 'INGRESOS' ? VERDE : AZUL } };
          cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = bordes;
        });
        wm.getRow(1).height = 44;
        const filas = regs.filter((r) => porN.has(String(r.n_centro)));
        filas.forEach((r, i) => cm.forEach(([, k], j) => {
          const c = porN.get(String(r.n_centro));
          const cell = wm.getCell(2 + i, j + 1);
          const v = { _prov: c.provincia_dpa, _can: c.canton_dpa, _ciu: c.ciudad }[k] ?? r[k];
          cell.value = ['cantidad', 'beneficiarios', 'n_centro'].includes(k) && v !== '' ? Number(v) : v;
          cell.font = { name: 'Arial', size: 10 }; cell.border = bordes;
        }));
        if (DEMO && filas.length) wm.headerFooter.oddHeader = '&C&"Arial,Bold"&KED1C26DATOS FICTICIOS DE DEMOSTRACIÓN';
        if (!filas.length) { wm.getCell(2, 1).value = 'Información por levantar.'; wm.getCell(2, 1).font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF8A6D00' } }; }
      }

      // stock y transporte del territorio filtrado (DPA 2026 MDG)
      const dpaCols = [['Cód. provincia', 'cod_prov', 9], ['Provincia', 'provincia_dpa', 18], ['Cód. cantón', 'cod_canton', 9], ['Cantón', 'canton_dpa', 18]];
      const extra = [
        ['STOCK', STOCK.filter((r) => !estado.prov || r.cod_prov === estado.prov), [['Fecha de corte', 'fecha_corte', 12], ['Hora', 'hora_corte', 8],
          ['Cód. provincia', 'cod_prov', 9], ['Provincia', 'provincia_dpa', 24], ['Tipo de kit', 'tipo_kit', 14], ['Stock disponible', 'stock_disponible', 12],
          ['Estado', 'estado_stock', 20]], 'FF8C86D9'],
        ['TRANSPORTE', TRANS.filter(enProvCan), [['Fecha de corte', 'fecha_corte', 12], ...dpaCols, ['Nivel', 'nivel_territorial', 11],
          ['Dirección territorial', 'direccion_territorial', 44], ['Tipo de vehículo', 'tipo_vehiculo', 12], ['Disponibles', 'disponibles', 11],
          ['Operativos', 'operativos', 11], ['No operativos', 'no_operativos', 11]], AZUL],
      ];
      for (const [nombre, filas, cm, color] of extra) {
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
          cell.value = /^\d+$/.test(String(v)) && !k.startsWith('cod_') ? Number(v) : v;
          cell.font = { name: 'Arial', size: 10 }; cell.border = bordes;
        }));
        if (!filas.length) { wm.getCell(2, 1).value = 'Sin registros para este territorio.'; wm.getCell(2, 1).font = { name: 'Arial', size: 10, italic: true }; }
      }

      // ARTICULOS_SENAE: la Consulta del registro de bienes sin elegir provincia (nacional: todas; con provincia: solo esa)
      {
        const filas = SENAE_DET.filter((r) => !estado.prov || r.cod_prov === estado.prov);
        const P = new Map(PUNTOS.map((p) => [p.id, p]));
        const cm = [['N.º', 'n', 6], ['Provincia', 'provincia_dpa', 20], ['Tipo de registro', 'tipo_registro', 26], ['Artículo o concepto', 'articulo', 30],
          ['Cantidad registrada', 'cantidad', 11], ['Fuente', 'fuente', 26], ['Observación', 'observacion', 26], ['Transporte', 'transporte', 24], ['Ruta', 'ruta', 28],
          ['Punto de retiro', 'punto_retiro', 24], ['Latitud retiro', '_latR', 11], ['Longitud retiro', '_lonR', 11], ['Fecha de retiro', 'fecha_retiro', 11],
          ['Punto de entrega', 'punto_entrega', 24], ['Latitud entrega', '_latE', 11], ['Longitud entrega', '_lonE', 11], ['Fecha de entrega', 'fecha_entrega', 11],
          ['Tipo de vehículo', 'tipo_vehiculo', 14], ['Estado de entrega', 'estado_entrega', 12], ['Entrega vigente', 'entrega_vigente', 11]];
        const wm = wb.addWorksheet('ARTICULOS_SENAE', { views: [{ state: 'frozen', xSplit: 3, ySplit: 4, showGridLines: false }] });
        wm.getCell(1, 1).value = 'Artículos SENAE: registro de bienes por provincia y transporte (15 al 22 de diciembre de 2026)';
        wm.getCell(1, 1).font = { name: 'Arial', size: 14, bold: true, color: { argb: AZUL } };
        wm.getCell(2, 1).value = `Fuente: MTDH, registro de bienes por provincia y transporte y matriz de movilización (corte 14/12/2026). Selección: ${estado.prov ? titulo(filas[0]?.provincia_dpa || '') : 'nacional, todas las provincias'}` +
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
      a.download = `centros_acopio_articulos_senae_${sufijo}${estado.poli ? '_poligono' : ''}.xlsx`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { console.error(e); alert('No se pudo generar el Excel.'); }
    btn.disabled = false;
  }

  // ---------------- interfaz ----------------
  function iniciarInterfaz() {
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
    let t; $('fTxt').oninput = () => { clearTimeout(t); t = setTimeout(() => { estado.txt = $('fTxt').value.trim(); actualizar(true); }, 250); };
    $('cCentros').onchange = () => { if ($('cCentros').checked) capa.addTo(map); else map.removeLayer(capa); pintarLeyenda(); };
    $('cPuntos').onchange = () => { if ($('cPuntos').checked) capaPuntos.addTo(map); else { map.removeLayer(capaPuntos); rutaDe = ''; pintarRutas(); } pintarLeyenda(); };
    $('btnLimpiar').onclick = () => { rutaDe = ''; pintarRutas(); $('fTxt').value = ''; estado.txt = ''; estado.sel = null; map.closePopup(); dibujo.clearLayers(); estado.poli = null; $('btnQuitarPoli').disabled = true; pintarNotaPoli(); fijar('prov', ''); };
    $('btnXlsx').onclick = descargarExcel;
    document.querySelectorAll('#expMapa button').forEach((b) => (b.onclick = () => descargarMapa(b.dataset.fmt)));
    iniciarCapas();
    iniciarRuta();
    iniciarDibujo();
  }

  async function iniciar() {
    try {
      iniciarMapa(); iniciarLeyenda();
      const [gj, prov, can, par, tr, pl, pit, stk, ing, egr, pe, ru, se, sd] = await Promise.all([json('data/centros_acopio.geojson'), json('data/dpa_provincias.geojson'),
        json('data/dpa_cantones.geojson'), json('data/dpa_parroquias_centros.geojson'),
        csv('data/transporte.csv'), csv('data/planificacion.csv'), csv('data/planificacion_items.csv'), csv('data/stock_kits.csv'), csv('data/ingresos.csv'), csv('data/egresos.csv'),
        json('data/puntos_entrega.geojson').catch(() => ({ features: [] })), csv('data/rutas_fedex.csv'), csv('data/articulos_senae.csv'), csv('data/articulos_senae_detalle.csv')]);
      CENTROS = gj.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
        _expI: expoTxt(f.properties.exp_inund), _expM: expoTxt(f.properties.exp_movma) }));
      TRANS = tr; PLAN = pl; PITEMS = pit; STOCK = stk; ING = ing; EGR = egr;
      PUNTOS = pe.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })); RUTAS = ru; SENAE = se; SENAE_DET = sd;
      armarTerritorio();
      // ingresos y egresos: solo registros reales; sin registros se muestran en 0 (sin datos ficticios)
      DPA.prov = prov; DPA.can = can; DPA.par = par;
      limites = {};
      provLayer = L.geoJSON(prov, { pane: 'dpa', interactive: false, style: { color: LIM(), weight: 1.6, opacity: 0.9, fill: false } }).addTo(map);
      iniciarInterfaz();
      crearCapa();
      capaRutas = L.layerGroup().addTo(map); capaPuntos = L.layerGroup().addTo(map);
      // capaBase: puntos del filtro territorial · capaExtra: orígenes y destinos de otras provincias del punto elegido
      capaBase = L.layerGroup().addTo(capaPuntos); capaExtra = L.layerGroup().addTo(capaPuntos);
      pintarDpa();
      actualizar(false);
    } catch (e) {
      console.error(e);
      $('loadingTxt').textContent = 'No se pudieron cargar los datos. Abra el mapa desde un servidor (GitHub Pages o «python -m http.server»).';
      return;
    }
    $('loading').classList.add('hide');
  }
  iniciar();
})();
