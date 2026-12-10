// Centros de Acopio · Fenómeno El Niño (MTDH)
// Mapa Leaflet estático. Datos: data/centros_acopio.geojson (scripts 04 y 05, a partir de la matriz
// Puntos_de_Donacion_2026_DPA_coordenadas.xlsx), data/logistica_canton.csv y data/movimientos.csv.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('es-EC');
  const titulo = (s) => String(s ?? '').toLowerCase().replace(/(^|[\s(–-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    .replace(/ (De|Del|La|Los|Las|Y|El)\b/g, (m) => m.toLowerCase());
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // ---------------- validación de la coordenada ----------------
  const VAL = {
    ok: { txt: 'Validado', color: '#2e9e5b', cls: 'Ubicado' },
    parcial: { txt: 'Validación parcial', color: '#F8931F', cls: 'Aproximado' },
    revisar: { txt: 'Revisar', color: '#ED1C26', cls: 'Revisar' },
  };
  function validacion(c) {
    if (c.coincide_dpa !== 'Sí' || c.val_calles === 'No coincide' || c.val_parroquia_osm === 'No coincide') return 'revisar';
    if (c.val_calles === 'Coincide' && c.val_parroquia_osm !== 'No coincide') return 'ok';
    return 'parcial';
  }

  const estado = { prov: '', can: '', par: '', txt: '', color: 'uno', sel: null, poli: null };
  let CENTROS = [], LOG = [], ING = [], EGR = [], map, capa, limites, base, dibujo, herramienta, capaDpa;
  const DPA = {}; // provincias, cantones, parroquias (GeoJSON)
  const marcadores = new Map();

  // ---------------- mapa ----------------
  const BASES = {
    osm: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }),
    // gris claro de Esri: no pide clave (CARTO exige API key fuera de localhost)
    claro: () => L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19, maxNativeZoom: 16, attribution: 'Mapa base © Esri, HERE, Garmin, © colaboradores de OpenStreetMap' }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19, maxNativeZoom: 16 }),
    ]),
    sat: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics' }),
  };
  function cambiarBase(k) { if (base) map.removeLayer(base); base = BASES[k]().addTo(map); }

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
    map.createPane('dpa'); map.getPane('dpa').style.zIndex = 420; map.getPane('dpa').style.pointerEvents = 'none';
    map.createPane('clic'); map.getPane('clic').style.zIndex = 405; // polígonos para filtrar desde el mapa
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
    let h = '<div class="lg-grupo"><h4>Centros de acopio</h4>';
    if (estado.color === 'uno') h += `<div class="row">${pin('#454193', '#FFC60A')}Centro de acopio</div>`;
    else h += Object.values(VAL).map((v) => `<div class="row">${pin(v.color, '#fff')}${v.txt}</div>`).join('');
    h +='<div class="row"><span class="cl-sw">3</span>Grupo de centros (clic para acercar)</div>';
    h += '</div><div class="lg-grupo"><h4>Límites</h4><div class="row"><span class="sw" style="border:2px solid #454193;background:#fff"></span>Provincia</div>';
    if (estado.prov) h += '<div class="row"><span class="sw" style="border:1.5px dashed #454193;background:#fff"></span>Cantón</div>';
    if (estado.can) h += '<div class="row"><span class="sw" style="border:1px dotted #6d68b8;background:#fff"></span>Parroquia (DPA)</div>';
    if (estado.poli) h += '<div class="row"><span class="sw" style="border:2px dashed #ED1C26;background:rgba(237,28,38,.08)"></span>Área seleccionada</div>';
    lgBody.innerHTML = h + '</div>';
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
      llenar($('fCan'), unicos(CENTROS.filter((c) => c.cod_prov === v), (c) => c.cod_canton, (c) => c.canton_dpa), 'Todos');
      $('fCan').disabled = !v; llenar($('fPar'), [], 'Todas'); $('fPar').disabled = true;
    } else if (nivel === 'can') {
      estado.can = v; estado.par = '';
      llenar($('fPar'), unicos(CENTROS.filter((c) => c.cod_canton === v), parKey, (c) => c.parroquia_dpa), 'Todas');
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
      const c = CENTROS.find((x) => parKey(x) === estado.par);
      f = DPA.par.features.filter((x) => c && x.properties.DPA_PARROQ === c.cod_poligono);
    } else if (estado.can) f = DPA.can.features.filter((x) => x.properties.DPA_CANTON === estado.can);
    else if (estado.prov) f = DPA.prov.features.filter((x) => x.properties.DPA_PROVIN === estado.prov);
    if (f.length) limites.sel = L.geoJSON(f, { pane: 'dpa', interactive: false, style: { color: '#FFC60A', weight: 3.5, fill: false } }).addTo(map);
  }

  // ---------------- filtros desde el mapa (clic en provincia → cantón → parroquia) ----------------
  function pintarDpa() {
    if (capaDpa) map.removeLayer(capaDpa);
    let feats, campo, nivel, estilo, cuenta;
    if (!estado.prov) {
      feats = DPA.prov.features; campo = 'DPA_PROVIN'; nivel = 'prov'; cuenta = (k) => CENTROS.filter((c) => c.cod_prov === k).length;
      estilo = { color: '#454193', weight: 0, fillColor: '#454193', fillOpacity: 0 };
    } else if (!estado.can) {
      feats = DPA.can.features.filter((f) => f.properties.DPA_PROVIN === estado.prov); campo = 'DPA_CANTON'; nivel = 'can';
      cuenta = (k) => CENTROS.filter((c) => c.cod_canton === k).length;
      estilo = { color: '#454193', weight: 1, dashArray: '4 3', fillColor: '#454193', fillOpacity: 0 };
    } else {
      feats = DPA.par.features.filter((f) => f.properties.DPA_CANTON === estado.can); campo = 'DPA_PARROQ'; nivel = 'par';
      cuenta = (k) => CENTROS.filter((c) => c.cod_poligono === k).length;
      estilo = { color: '#6d68b8', weight: 0.9, dashArray: '2 3', fillColor: '#454193', fillOpacity: 0 };
    }
    const nombre = (p) => p.DPA_DESPAR || p.DPA_DESCAN || p.DPA_DESPRO;
    capaDpa = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
      pane: 'clic', style: () => estilo,
      onEachFeature: (f, l) => {
        const k = f.properties[campo], n = cuenta(k);
        l.bindTooltip(`<b>${esc(titulo(nombre(f.properties)))}</b><br>${n ? `${n} centro(s) de acopio · clic para filtrar` : 'Sin centros de acopio'}`, { sticky: true, className: 'tt' });
        l.on('mouseover', () => l.setStyle({ fillOpacity: n ? 0.12 : 0.04, weight: Math.max(estilo.weight, 1.5) }));
        l.on('mouseout', () => capaDpa.resetStyle(l));
        l.on('click', () => {
          if (!n || herramienta?.enabled()) return;
          if (nivel !== 'par') return fijar(nivel, k);
          // parroquia: el polígono DPA puede reunir varias parroquias urbanas (cabecera cantonal)
          const keys = [...new Set(CENTROS.filter((c) => c.cod_poligono === k).map(parKey))];
          if (keys.length === 1) fijar('par', keys[0]);
          else l.bindPopup(`<div class="pop"><h3>${esc(titulo(nombre(f.properties)))}</h3><p class="sub3">Este polígono de la DPA reúne ${keys.length} parroquias urbanas con centros. Elija una:</p>` +
            keys.map((q) => `<a href="#" class="lnk-par" data-k="${esc(q)}">${esc(titulo(CENTROS.find((c) => parKey(c) === q).parroquia_dpa))}</a>`).join('<br>') + '</div>').openPopup();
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
    const v = VAL[validacion(c)];
    const col = estado.color === 'estado' ? v.color : '#454193';
    const borde = estado.color === 'estado' ? '#fff' : '#FFC60A';
    return L.divIcon({ className: 'mk' + (sel ? ' sel' : ''), html: `<i style="--c:${col};--b:${borde}"></i>`,
      iconSize: [26, 26], iconAnchor: [13, 31], popupAnchor: [0, -28] });
  }
  const de = (regs, ns) => regs.filter((r) => ns.has(String(r.n_centro)));
  const actas = (regs) => new Set(regs.map((r) => r.n_acta).filter(Boolean)).size;
  function popup(c) {
    const fila = (k, v) => (v !== '' && v != null ? `<tr><td>${k}</td><td>${esc(v)}</td></tr>` : '');
    const v = VAL[validacion(c)];
    const dest = `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}`;
    const enlace = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|www\.google\.com\/maps|maps\.google\.com)/.test(c.enlace_maps || '') ? c.enlace_maps : '';
    const ns = new Set([String(c.n)]);
    const ing = de(ING, ns), egr = de(EGR, ns);
    const regTxt = (r) => (r.length ? `${r.length} registro(s) · ${actas(r)} acta(s)` : (ING.length || EGR.length ? 'Sin registros' : 'Por levantar'));
    return `<div class="pop"><h3>Centro de acopio · ${esc(c.ciudad)}</h3>
      <p class="sub3">N.º ${c.n} · <span class="est est-${v.cls}">${v.txt}</span></p>
      <table>${fila('Provincia', titulo(c.provincia_dpa))}${fila('Cantón', titulo(c.canton_dpa))}
      ${fila('Parroquia', `${titulo(c.parroquia_dpa)} (${(c.tipo_parroquia || '').toLowerCase()})`)}${fila('Provincia / distrito', c.prov_distrito)}
      ${fila('Dirección', c.direccion)}${fila('Días de atención', c.dias_atencion)}${fila('Horario', c.horario)}
      ${fila('Ingresos', regTxt(ing))}${fila('Egresos', regTxt(egr))}</table>
      <details class="val"><summary>Validación de la coordenada</summary><table>
      ${fila('Polígono DPA', c.coincide_dpa === 'Sí' ? 'Coincide' : 'No coincide')}
      ${fila('Parroquia (OSM)', c.val_parroquia_osm ? `${c.val_parroquia_osm}${c.parroquia_osm ? ' – ' + c.parroquia_osm : ''}` : '')}
      ${fila('Calles', c.val_calles)}${fila('Detalle', c.calles_detalle)}${fila('Fuente', c.fuente_coord)}${fila('Lugar del enlace', c.lugar_gmaps)}
      ${fila('Coordenadas', `${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}`)}</table></details>
      <div class="acciones"><a class="a1" href="${dest}" target="_blank" rel="noopener">Cómo llegar</a>
      ${enlace ? `<a class="a2" href="${esc(enlace)}" target="_blank" rel="noopener">Ver enlace original</a>` : ''}</div></div>`;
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
    for (const k of [prev, n]) {
      const m = marcadores.get(k); const c = CENTROS.find((x) => x.n === k);
      if (m && c) m.setIcon(icono(c, k === n));
    }
    document.querySelectorAll('.it').forEach((e) => e.classList.toggle('sel', Number(e.dataset.n) === n));
    if (volar) {
      const m = marcadores.get(n); if (!m) return;
      if (capa.zoomToShowLayer && map.getZoom() < 15) {
        map.flyTo(m.getLatLng(), 16, { duration: 0.6 });
        map.once('moveend', () => capa.zoomToShowLayer(m, () => m.openPopup()));
      } else if (capa.zoomToShowLayer) capa.zoomToShowLayer(m, () => m.openPopup());
      else { map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 16), { duration: 0.6 }); map.once('moveend', () => m.openPopup()); }
    }
  }

  // ---------------- panel derecho ----------------
  function pintarPanel() {
    const lista = filtrados();
    const P = CENTROS.find((c) => c.cod_prov === estado.prov), C = CENTROS.find((c) => c.cod_canton === estado.can);
    const Q = CENTROS.find((c) => parKey(c) === estado.par);
    $('ambito').innerHTML = Q ? `Parroquia ${esc(titulo(Q.parroquia_dpa))}<small>${esc(titulo(Q.canton_dpa))} · ${esc(titulo(Q.provincia_dpa))}</small>`
      : C ? `Cantón ${esc(titulo(C.canton_dpa))}<small>${esc(titulo(C.provincia_dpa))}</small>`
      : P ? `Provincia ${esc(titulo(P.provincia_dpa))}<small>Ecuador</small>` : 'Nivel nacional<small>Ecuador</small>';
    if (estado.poli) $('ambito').innerHTML += '<small>· dentro del área dibujada</small>';

    // indicadores: centros, ingresos y egresos (de los centros filtrados)
    const ns = new Set(lista.map((c) => String(c.n)));
    const ing = de(ING, ns), egr = de(EGR, ns);
    const hay = ING.length + EGR.length > 0;
    const sub = (r) => (hay ? `<span class="kpi-s">${nf.format(actas(r))} acta(s)</span>` : '');
    $('kpis').innerHTML =
      `<div class="kpi"><span class="kpi-v">${nf.format(lista.length)}</span><span class="kpi-l">Centros de acopio</span></div>` +
      `<div class="kpi k2"><span class="kpi-v">${hay ? nf.format(ing.length) : '–'}</span><span class="kpi-l">Ingresos</span>${sub(ing)}</div>` +
      `<div class="kpi k3"><span class="kpi-v">${hay ? nf.format(egr.length) : '–'}</span><span class="kpi-l">Egresos</span>${sub(egr)}</div>`;
    $('notaMov').hidden = hay;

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
    document.querySelector('#barras').previousElementSibling.lastChild.textContent = porCanton ? 'Centros por cantón' : 'Centros por provincia';
    $('barras').innerHTML = [...cuenta.entries()].sort((a, b) => b[1].n - a[1].n || a[1].nom.localeCompare(b[1].nom, 'es')).map(([k, e]) =>
      `<div class="bar${k === activo ? ' sel' : ''}" data-k="${k}" title="Filtrar ${esc(titulo(e.nom))}"><span class="lb">${esc(titulo(e.nom))}</span>` +
      `<span class="tr"><span class="fl" style="width:${(100 * e.n) / max}%;background:${!activo || k === activo ? '#454193' : '#cfccf1'}"></span></span><span class="vl">${e.n}</span></div>`).join('');
    document.querySelectorAll('#barras .bar').forEach((b) => (b.onclick = () => {
      if (porCanton) fijar('can', b.dataset.k === estado.can ? '' : b.dataset.k);
      else fijar('prov', b.dataset.k === estado.prov ? '' : b.dataset.k);
    }));

    // logística por provincia y cantón
    const log = LOG.filter((r) => (!estado.prov || r.cod_prov === estado.prov) && (!estado.can || r.cod_canton === estado.can));
    const num = (k) => log.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const levantado = log.some((r) => r.camionetas_operativas !== '' || r.camiones_operativos !== '');
    const nivel = estado.can ? 'del cantón' : estado.prov ? 'de la provincia' : 'nacional';
    const conDato = log.filter((r) => r.camionetas_operativas !== '' || r.camiones_operativos !== '').length;
    $('logistica').innerHTML =
      `<div class="mini"><div><b>${levantado ? nf.format(num('camionetas_operativas')) : '–'}</b><span>Camionetas operativas</span></div>` +
      `<div><b>${levantado ? nf.format(num('camiones_operativos')) : '–'}</b><span>Camiones operativos</span></div></div>` +
      `<p class="note" style="margin-top:7px">Total ${nivel}${levantado ? ` · ${conDato} de ${log.length} cantón(es) reportados` : ''}.</p>` +
      (levantado ? '' : '<p class="porlevantar">Por levantar: camionetas y camiones operativos por provincia y cantón.</p>');

    // listado
    $('lista').innerHTML = lista.length ? lista.map((c) => {
      const v = VAL[validacion(c)];
      return `<div class="it${c.n === estado.sel ? ' sel' : ''}" data-n="${c.n}"><b>${c.n}. ${esc(c.ciudad)}</b><span class="est est-${v.cls}">${v.txt}</span>` +
        `<small>${esc(c.direccion)}<br>${esc(c.dias_atencion)} · ${esc(c.horario)}</small></div>`;
    }).join('') : '<p class="empty">No hay centros con ese filtro.</p>';
    document.querySelectorAll('#lista .it').forEach((e) => (e.onclick = () => seleccionar(Number(e.dataset.n))));
  }

  function actualizar(ajustar) { pintarPuntos(ajustar); pintarPanel(); pintarLeyenda(); if (estado.poli) pintarNotaPoli(); }

  // ---------------- descarga Excel (formato de la matriz PUNTOS_DONACION) ----------------
  const MORADO = 'FF8C79B8', AZUL = 'FF454193', VERDE = 'FF2E7D32', NARANJA = 'FFB45309';
  const GRUPOS = [ // [título, color, columnas: [encabezado, clave, ancho]]
    ['Según el PDF', MORADO, [['N.º', 'n', 5], ['Provincia', 'provincia', 20], ['Provincia / Distrito', 'prov_distrito', 24], ['Ciudad', 'ciudad', 16], ['Parroquia', 'parroquia_pdf', 18]]],
    ['DPA 2026 – MDG', AZUL, [['Cód. provincia', 'cod_prov', 9], ['Provincia (DPA)', 'provincia_dpa', 20], ['Cód. cantón', 'cod_canton', 9], ['Cantón (DPA)', 'canton_dpa', 20],
      ['Cód. parroquia', 'cod_parroquia', 10], ['Parroquia (DPA)', 'parroquia_dpa', 22], ['Tipo de parroquia', 'tipo_parroquia', 16], ['Cód. cabecera / parroquia rural', 'cod_poligono', 13], ['Observación DPA', 'obs_dpa', 40]]],
    ['Según el PDF', MORADO, [['Dirección', 'direccion', 44], ['Ubicación (enlace)', 'enlace_maps', 13]]],
    ['Ubicación y validación espacial', VERDE, [['Latitud', 'lat', 11], ['Longitud', 'lon', 11], ['Fuente de la coordenada', 'fuente_coord', 24], ['Lugar que muestra Google Maps', 'lugar_gmaps', 34],
      ['Precisión', 'precision', 16], ['Cód. DPA donde cae el punto', 'cod_dpa_punto', 13], ['¿Coincide con la DPA asignada?', 'coincide_dpa', 14]]],
    ['Según el PDF', MORADO, [['Días de atención', 'dias_atencion', 28], ['Horario', 'horario', 13], ['Pág. PDF', 'pag_pdf', 7]]],
    ['Validación de parroquia y calles (OpenStreetMap)', NARANJA, [['Parroquia según OSM', 'parroquia_osm', 22], ['Validación parroquia', 'val_parroquia_osm', 16],
      ['Validación calles', 'val_calles', 16], ['Detalle de calles (distancia al punto)', 'calles_detalle', 50], ['Coordenada corregida', 'coord_corregida', 12], ['Estado de la validación', '_val', 16]]],
  ];
  async function descargarExcel() {
    const lista = filtrados();
    if (!lista.length) { alert('No hay centros con el filtro actual.'); return; }
    const btn = $('btnXlsx'); btn.disabled = true;
    try {
      const wb = new ExcelJS.Workbook(); wb.creator = 'DGID – SGDE – MTDH';
      const ws = wb.addWorksheet('PUNTOS_DONACION', { views: [{ state: 'frozen', xSplit: 2, ySplit: 5, showGridLines: false }] });
      const cols = GRUPOS.flatMap((g) => g[2]);
      const ncol = cols.length;
      const borde = { style: 'thin', color: { argb: 'FFB9A9DA' } };
      const bordes = { top: borde, left: borde, bottom: borde, right: borde };
      ws.getCell(1, 1).value = 'Puntos de Donación 2026 – Ministerio de Trabajo y Desarrollo Humano';
      ws.getCell(1, 1).font = { name: 'Arial', size: 14, bold: true, color: { argb: AZUL } };
      const amb = $('ambito').innerText.split(/\n+/).map((s) => s.replace(/^·\s*/, '').trim()).filter(Boolean).join(' · ');
      ws.getCell(2, 1).value = `Fuentes: Puntos_de_Donacion_2026_VF.pdf (MTDH) y matriz Puntos_de_Donacion_2026_DPA_coordenadas.xlsx; codificación DPA 2026 (MDG). Coordenadas WGS84 (EPSG:4326). Selección: ${amb}${estado.txt ? ` · búsqueda «${estado.txt}»` : ''}. Descargado: ${new Date().toLocaleDateString('es-EC')}.`;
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
          let v = k === '_val' ? VAL[validacion(c)].txt : c[k];
          if (k === 'enlace_maps') v = c.enlace_maps ? { text: c.enlace_texto || 'Ver en mapa', hyperlink: c.enlace_maps } : (c.enlace_texto || '');
          if (k === 'lat' || k === 'lon') { cell.numFmt = '0.000000'; v = Number(v); }
          if (k === 'n' || k === 'pag_pdf') v = v === '' ? '' : Number(v);
          cell.value = v ?? '';
          cell.font = { name: 'Arial', size: 10, ...(k === 'enlace_maps' && c.enlace_maps ? { color: { argb: 'FF6A1B9A' }, underline: true } : {}) };
          cell.alignment = { horizontal: ['direccion', 'obs_dpa', 'lugar_gmaps', 'calles_detalle'].includes(k) ? 'left' : 'center', vertical: 'middle', wrapText: true };
          cell.border = bordes;
          if (k === 'provincia') { cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF4B2A84' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEE9F6' } }; }
          const verde = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2F0D9' } }, rojo = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8D7DA' } }, ambar = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF4D6' } };
          if (k === 'coincide_dpa') cell.fill = v === 'Sí' ? verde : rojo;
          if (k === 'val_parroquia_osm' || k === 'val_calles') cell.fill = v === 'Coincide' ? verde : v === 'No coincide' ? rojo : ambar;
          if (k === '_val') cell.fill = v === 'Validado' ? verde : v === 'Revisar' ? rojo : ambar;
        });
        ws.getRow(r).height = 30;
      });
      ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + lista.length, column: ncol } };

      // hojas de registros: INGRESOS y EGRESOS (una fila por bien y acta) de los centros descargados
      const porN = new Map(lista.map((c) => [String(c.n), c]));
      const colsCentro = [['N.º centro', 'n_centro', 9], ['Provincia', '_prov', 16], ['Cantón', '_can', 18], ['Ciudad', '_ciu', 16]];
      const bienes = [['Tipo de acopio (ENOS / Campaña)', 'tipo_acopio', 18], ['Categoría', 'categoria', 20], ['Descripción del bien', 'descripcion', 34],
        ['Cantidad', 'cantidad', 10], ['Unidad', 'unidad', 12]];
      const hojas = [
        ['INGRESOS', ING, [...colsCentro,['Fecha de ingreso', 'fecha', 13], ...bienes, ['Origen / donante', 'origen', 26], ['N.º de acta de ingreso', 'n_acta', 16], ['Observación', 'observacion', 30]]],
        ['EGRESOS', EGR, [...colsCentro,['Fecha de egreso', 'fecha', 13], ...bienes, ['Destino (lugar, albergue o comunidad)', 'destino', 28],
          ['Beneficiarios (n.º de familias)', 'beneficiarios', 14], ['N.º de acta de entrega / egreso', 'n_acta', 16], ['Observación', 'observacion', 30]]],
      ];
      for (const [nombre, regs, cm] of hojas) {
        const wm = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1, showGridLines: false }] });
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
        if (!filas.length) { wm.getCell(2, 1).value = 'Información por levantar.'; wm.getCell(2, 1).font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF8A6D00' } }; }
      }

      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const sufijo = norm($('ambito').firstChild.textContent).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      a.download = `centros_acopio_${sufijo}${estado.poli ? '_poligono' : ''}.xlsx`;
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
    document.querySelectorAll('#segColor .seg-btn').forEach((b) => (b.onclick = () => {
      document.querySelectorAll('#segColor .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      estado.color = b.dataset.color; pintarPuntos(false); pintarLeyenda();
    }));
    llenar($('fProv'), unicos(CENTROS, (c) => c.cod_prov, (c) => c.provincia_dpa), 'Todas');
    $('fProv').onchange = () => fijar('prov', $('fProv').value);
    $('fCan').onchange = () => fijar('can', $('fCan').value);
    $('fPar').onchange = () => fijar('par', $('fPar').value);
    let t; $('fTxt').oninput = () => { clearTimeout(t); t = setTimeout(() => { estado.txt = $('fTxt').value.trim(); actualizar(true); }, 250); };
    $('cCentros').onchange = () => ($('cCentros').checked ? capa.addTo(map) : map.removeLayer(capa));
    $('btnLimpiar').onclick = () => { $('fTxt').value = ''; estado.txt = ''; estado.sel = null; map.closePopup(); dibujo.clearLayers(); estado.poli = null; $('btnQuitarPoli').disabled = true; pintarNotaPoli(); fijar('prov', ''); };
    $('btnXlsx').onclick = descargarExcel;
    iniciarDibujo();
  }

  async function iniciar() {
    try {
      iniciarMapa(); iniciarLeyenda();
      const [gj, prov, can, par, log, ing, egr] = await Promise.all([json('data/centros_acopio.geojson'), json('data/dpa_provincias.geojson'),
        json('data/dpa_cantones.geojson'), json('data/dpa_parroquias_centros.geojson'),
        csv('data/logistica_canton.csv'), csv('data/ingresos.csv'), csv('data/egresos.csv')]);
      CENTROS = gj.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
      LOG = log; ING = ing; EGR = egr;
      DPA.prov = prov; DPA.can = can; DPA.par = par;
      limites = {};
      L.geoJSON(prov, { pane: 'dpa', interactive: false, style: { color: '#454193', weight: 1.6, opacity: 0.9, fill: false } }).addTo(map);
      iniciarInterfaz();
      crearCapa();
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
