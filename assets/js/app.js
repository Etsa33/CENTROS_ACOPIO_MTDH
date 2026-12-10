// Centros de Acopio · Derechos con Dignidad (MTDH)
// Mapa Leaflet estático: lee data/centros_acopio.geojson (generado por scripts/04_construir_centros.py)
// y las tablas por levantar data/logistica_provincial.csv y data/movimientos.csv.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('es-EC');
  const titulo = (s) => String(s).toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Del|La|Los|Las|Y)\b/g, (m) => m.toLowerCase()).replace(/^./, (c) => c.toUpperCase());

  const COLOR_ESTADO = { Ubicado: '#2e9e5b', Aproximado: '#F8931F', Revisar: '#ED1C26' };
  const TXT_ESTADO = { Ubicado: 'Ubicado', Aproximado: 'Aproximado', Revisar: 'Por verificar' };
  const estado = { prov: '', ciu: '', txt: '', color: 'uno', sel: null };
  let CENTROS = [], LOG = [], MOV = [], map, capa, etiquetas, limites, base;
  const marcadores = new Map();

  // ---------------- mapa ----------------
  const BASES = {
    osm: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }),
    claro: () => L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19, subdomains: 'abcd', attribution: '© OpenStreetMap · © <a href="https://carto.com/attributions">CARTO</a>' }),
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
    map.createPane('sel'); map.getPane('sel').style.zIndex = 430; map.getPane('sel').style.pointerEvents = 'none';
    cambiarBase('osm');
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
    const pin = (c) => `<span class="pt" style="background:${c};border:2.5px solid ${c === '#454193' ? '#FFC60A' : '#fff'};box-shadow:0 0 0 1px ${c}"></span>`;
    let h = '<div class="lg-grupo"><h4>Centros de acopio</h4>';
    if (estado.color === 'uno') h += `<div class="row">${pin('#454193')}Punto de donación</div>`;
    else h += Object.keys(COLOR_ESTADO).map((k) => `<div class="row">${pin(COLOR_ESTADO[k])}${TXT_ESTADO[k]}</div>`).join('');
    h += '</div><div class="lg-grupo"><h4>Límites</h4><div class="row"><span class="sw" style="border:2px solid #454193;background:#fff"></span>Provincia</div></div>';
    lgBody.innerHTML = h;
  }

  // ---------------- datos ----------------
  async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url} (${r.status})`); return r.json(); }
  async function csv(url) {
    try {
      const r = await fetch(url); if (!r.ok) return [];
      const t = (await r.text()).replace(/^﻿/, '').trim();
      if (!t) return [];
      const filas = t.split(/\r?\n/).map(parseLinea);
      const cab = filas.shift();
      return filas.filter((f) => f.some((x) => x !== '')).map((f) => Object.fromEntries(cab.map((c, i) => [c, f[i] ?? ''])));
    } catch { return []; }
  }
  function parseLinea(l) { // CSV con comillas
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out;
  }

  // ---------------- filtros ----------------
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function filtrados() {
    const t = norm(estado.txt);
    return CENTROS.filter((c) => (!estado.prov || c.provincia === estado.prov) && (!estado.ciu || c.ciudad === estado.ciu) &&
      (!t || norm([c.direccion, c.ciudad, c.parroquia_pdf, c.prov_distrito, c.provincia, c.id].join(' ')).includes(t)));
  }
  function llenar(sel, valores, todos) {
    sel.innerHTML = `<option value="">${todos}</option>` + valores.map((v) => `<option value="${esc(v)}">${esc(titulo(v))}</option>`).join('');
  }
  function fijarProv(p) {
    estado.prov = p; estado.ciu = '';
    $('fProv').value = p;
    const ciudades = [...new Set(CENTROS.filter((c) => c.provincia === p).map((c) => c.ciudad))].sort((a, b) => a.localeCompare(b, 'es'));
    llenar($('fCiu'), ciudades, 'Todas'); $('fCiu').disabled = !p;
    resaltarProv(); actualizar(true);
  }

  function resaltarProv() {
    if (limites?.sel) { map.removeLayer(limites.sel); limites.sel = null; }
    if (!estado.prov || !limites) return;
    const f = limites.gj.features.filter((x) => norm(x.properties.DPA_DESPRO) === norm(estado.prov));
    if (f.length) limites.sel = L.geoJSON(f, { pane: 'sel', interactive: false, style: { color: '#FFC60A', weight: 3.5, fill: false } }).addTo(map);
  }

  // ---------------- marcadores ----------------
  function icono(c, sel) {
    const col = estado.color === 'estado' ? COLOR_ESTADO[c.estado_coord] : '#454193';
    const borde = estado.color === 'estado' ? '#fff' : '#FFC60A';
    return L.divIcon({ className: 'mk' + (sel ? ' sel' : ''), html: `<i style="--c:${col};--b:${borde}"></i>`,
      iconSize: [26, 26], iconAnchor: [13, 31], popupAnchor: [0, -28], tooltipAnchor: [12, -18] });
  }
  function popup(c) {
    const fila = (k, v) => (v ? `<tr><td>${k}</td><td>${esc(v)}</td></tr>` : '');
    const dest = `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}`;
    const enlace = c.enlace_maps && /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|www\.google\.com\/maps|maps\.google\.com)/.test(c.enlace_maps) ? c.enlace_maps : '';
    return `<div class="pop"><h3>Centro de acopio · ${esc(titulo(c.ciudad))}</h3>
      <p class="sub3">${esc(c.id)} · <span class="est est-${c.estado_coord}">${TXT_ESTADO[c.estado_coord]}</span></p>
      <table>${fila('Provincia', titulo(c.provincia))}${fila('Provincia / distrito', c.prov_distrito)}${fila('Parroquia', c.parroquia_pdf)}
      ${fila('Dirección', c.direccion)}${fila('Días de atención', c.dias_atencion)}${fila('Horario', c.horario)}
      ${fila('Coordenadas', `${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}`)}</table>
      ${c.observacion ? `<div class="obs">${esc(c.observacion)}</div>` : ''}
      <div class="acciones"><a class="a1" href="${dest}" target="_blank" rel="noopener">Cómo llegar</a>
      ${enlace ? `<a class="a2" href="${esc(enlace)}" target="_blank" rel="noopener">Enlace del PDF</a>` : ''}</div></div>`;
  }
  function pintarPuntos(ajustar) {
    capa.clearLayers(); etiquetas.clearLayers(); marcadores.clear();
    const lista = filtrados();
    for (const c of lista) {
      const m = L.marker([c.lat, c.lon], { icon: icono(c, estado.sel === c.id), riseOnHover: true, title: `${titulo(c.ciudad)} – ${c.direccion}` })
        .bindPopup(() => popup(c), { maxWidth: 330 })
        .on('click', () => seleccionar(c.id, false));
      m.addTo(capa); marcadores.set(c.id, m);
    }
    const ciudades = new Map();
    lista.forEach((c) => { if (!ciudades.has(c.ciudad)) ciudades.set(c.ciudad, c); });
    ciudades.forEach((c) => L.tooltip({ permanent: true, direction: 'right', className: 'lbl-ciudad', offset: [10, -16] })
      .setLatLng([c.lat, c.lon]).setContent(esc(titulo(c.ciudad))).addTo(etiquetas));
    $('nCentros').textContent = nf.format(lista.length);
    if (ajustar) {
      if (lista.length && (estado.prov || estado.ciu || estado.txt)) map.flyToBounds(L.latLngBounds(lista.map((c) => [c.lat, c.lon])).pad(0.25), { maxZoom: 15, duration: 0.6 });
      else if (!estado.prov && !estado.ciu && !estado.txt) map.flyTo([-1.6, -78.6], 7, { duration: 0.6 });
    }
  }
  function seleccionar(id, volar = true) {
    const prev = estado.sel; estado.sel = id;
    for (const k of [prev, id]) {
      const m = marcadores.get(k); const c = CENTROS.find((x) => x.id === k);
      if (m && c) m.setIcon(icono(c, k === id));
    }
    document.querySelectorAll('.it').forEach((e) => e.classList.toggle('sel', e.dataset.id === id));
    if (volar) {
      const m = marcadores.get(id); if (!m) return;
      map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 16), { duration: 0.6 });
      map.once('moveend', () => m.openPopup());
    }
  }

  // ---------------- panel derecho ----------------
  function pintarPanel() {
    const lista = filtrados();
    const provs = new Set(lista.map((c) => c.provincia));
    const ciud = new Set(lista.map((c) => c.ciudad));
    const rev = lista.filter((c) => c.estado_coord !== 'Ubicado').length;
    $('ambito').innerHTML = estado.ciu ? `${esc(titulo(estado.ciu))}<small>${esc(titulo(estado.prov))}</small>`
      : estado.prov ? `Provincia ${esc(titulo(estado.prov))}<small>Ecuador</small>` : 'Nivel nacional<small>Ecuador</small>';
    $('kpis').innerHTML =
      `<div class="kpi"><span class="kpi-v">${nf.format(lista.length)}</span><span class="kpi-l">Centros de acopio</span></div>` +
      `<div class="kpi k2"><span class="kpi-v">${nf.format(provs.size)}</span><span class="kpi-l">Provincias</span></div>` +
      `<div class="kpi k3"><span class="kpi-v">${nf.format(ciud.size)}</span><span class="kpi-l">Ciudades</span></div>` +
      `<div class="kpi k4"><span class="kpi-v">${nf.format(rev)}</span><span class="kpi-l">Ubicaciones por verificar o aproximadas</span></div>`;

    // barras por provincia (siempre nacional, la seleccionada resaltada)
    const cuenta = {};
    CENTROS.forEach((c) => (cuenta[c.provincia] = (cuenta[c.provincia] || 0) + 1));
    const max = Math.max(...Object.values(cuenta));
    $('barras').innerHTML = Object.entries(cuenta).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(([p, n]) =>
      `<div class="bar${p === estado.prov ? ' sel' : ''}" data-prov="${esc(p)}" title="Filtrar ${esc(titulo(p))}"><span class="lb">${esc(titulo(p))}</span>` +
      `<span class="tr"><span class="fl" style="width:${(100 * n) / max}%;background:${!estado.prov || p === estado.prov ? '#454193' : '#cfccf1'}"></span></span><span class="vl">${n}</span></div>`).join('');
    document.querySelectorAll('#barras .bar').forEach((b) => (b.onclick = () => fijarProv(b.dataset.prov === estado.prov ? '' : b.dataset.prov)));

    // logística provincial
    const log = LOG.filter((r) => !estado.prov || r.provincia === estado.prov);
    const num = (k) => log.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const levantado = log.some((r) => r.camionetas_operativas !== '' || r.camiones_operativos !== '');
    const enc = estado.prov ? log[0]?.encargado : '';
    $('logistica').innerHTML =
      `<div class="mini"><div><b>${levantado ? nf.format(num('camionetas_operativas')) : '–'}</b><span>Camionetas operativas</span></div>` +
      `<div><b>${levantado ? nf.format(num('camiones_operativos')) : '–'}</b><span>Camiones operativos</span></div></div>` +
      (estado.prov ? `<p class="note" style="margin-top:7px"><b>Encargado de centros de acopio:</b> ${esc(enc || 'por confirmar')}</p>` : '') +
      (levantado ? '' : '<p class="porlevantar">Información por levantar: la logística se maneja en cada provincia.</p>');

    // ingresos y egresos
    const ids = new Set(lista.map((c) => c.id));
    const mov = MOV.filter((r) => ids.has(r.id_centro));
    const ing = mov.filter((r) => /^ingreso/i.test(r.tipo)), egr = mov.filter((r) => /^egreso/i.test(r.tipo));
    const actas = new Set(mov.map((r) => r.n_acta).filter(Boolean));
    $('movimientos').innerHTML =
      `<div class="mini"><div><b>${mov.length ? nf.format(ing.length) : '–'}</b><span>Ingresos</span></div>` +
      `<div><b>${mov.length ? nf.format(egr.length) : '–'}</b><span>Egresos</span></div></div>` +
      (mov.length ? `<p class="note" style="margin-top:7px">${nf.format(actas.size)} acta(s) registrada(s).</p>`
        : '<p class="porlevantar">Por levantar: registro de ingresos y egresos de cada centro, con su acta.</p>');

    // listado
    $('lista').innerHTML = lista.length ? lista.map((c) =>
      `<div class="it${c.id === estado.sel ? ' sel' : ''}" data-id="${c.id}"><b>${esc(titulo(c.ciudad))}</b><span class="est est-${c.estado_coord}">${TXT_ESTADO[c.estado_coord]}</span>` +
      `<small>${esc(c.direccion)}<br>${esc(c.dias_atencion)} · ${esc(c.horario)}</small></div>`).join('')
      : '<p class="empty">No hay centros con ese filtro.</p>';
    document.querySelectorAll('#lista .it').forEach((e) => (e.onclick = () => seleccionar(e.dataset.id)));
  }

  function actualizar(ajustar) { pintarPuntos(ajustar); pintarPanel(); pintarLeyenda(); }

  // ---------------- descarga CSV ----------------
  function descargarCsv() {
    const campos = ['id', 'provincia', 'prov_distrito', 'ciudad', 'parroquia_pdf', 'direccion', 'dias_atencion', 'horario', 'lat', 'lon', 'estado_coord', 'observacion', 'enlace_maps'];
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const txt = '﻿' + [campos.join(','), ...filtrados().map((c) => campos.map((k) => q(c[k])).join(','))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
    a.download = `centros_acopio_${estado.prov ? norm(estado.prov).replace(/\s+/g, '_') : 'nacional'}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
    const provs = [...new Set(CENTROS.map((c) => c.provincia))].sort((a, b) => a.localeCompare(b, 'es'));
    llenar($('fProv'), provs, 'Todas');
    $('fProv').onchange = () => fijarProv($('fProv').value);
    $('fCiu').onchange = () => { estado.ciu = $('fCiu').value; actualizar(true); };
    let t; $('fTxt').oninput = () => { clearTimeout(t); t = setTimeout(() => { estado.txt = $('fTxt').value.trim(); actualizar(true); }, 250); };
    $('cCentros').onchange = () => ($('cCentros').checked ? capa.addTo(map) : map.removeLayer(capa));
    $('cEtiquetas').onchange = () => ($('cEtiquetas').checked ? etiquetas.addTo(map) : map.removeLayer(etiquetas));
    $('btnLimpiar').onclick = () => { $('fTxt').value = ''; estado.txt = ''; estado.sel = null; map.closePopup(); fijarProv(''); };
    $('btnCsv').onclick = descargarCsv;
  }

  async function iniciar() {
    try {
      iniciarMapa(); iniciarLeyenda();
      const [gj, prov, log, mov] = await Promise.all([json('data/centros_acopio.geojson'), json('data/dpa_provincias.geojson'),
        csv('data/logistica_provincial.csv'), csv('data/movimientos.csv')]);
      CENTROS = gj.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
      LOG = log; MOV = mov;
      limites = { gj: prov, capa: L.geoJSON(prov, { pane: 'dpa', interactive: false, style: { color: '#454193', weight: 1.6, opacity: 0.9, fill: false } }).addTo(map) };
      capa = L.layerGroup().addTo(map);
      etiquetas = L.layerGroup();
      iniciarInterfaz();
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
