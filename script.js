const map = L.map('map', { preferCanvas: true });
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
map.setView([21.981055, -98.998532], 11);
setTimeout(() => map.invalidateSize(), 60);//Crea el mapa y lo centra en Ciudad Valles
window.addEventListener('resize', () => map.invalidateSize());

const routeColors = ['#e41a1c', '#377eb8', '#4daf4a', '#984ea3', '#ff7f00', '#a65628', '#f781bf', '#999999', '#66c2a5', '#fc8d62', '#8da0cb', '#e78ac3', '#a6d854', '#ffd92f', '#e5c494', '#b3b3b3'];

const fileInput = document.getElementById('fileInput');
const legendEl = document.getElementById('legend');
const filtersEl = document.getElementById('filters');
const qEl = document.getElementById('q');
const qMedEl = document.getElementById('qMedidor');
const btnMedGo = document.getElementById('btnMedidorGo');
const btnClear = document.getElementById('btnClear');
const btnClearMap = document.getElementById('btnClearMap');
const btnResetView = document.getElementById('btnResetView');
const btnToggleAll = document.getElementById('btnToggleAll');
const countEl = document.getElementById('count');
const dropsEl = document.getElementById('drops');

const dwellEl = document.getElementById('dwell');
const walkDefaultEl = document.getElementById('walkDefault');
const walkSpeedEl = document.getElementById('walkSpeed');
const cb2opt = document.getElementById('cb2opt');
const btnBuildTrips = document.getElementById('btnBuildTrips');
const btnTripsCSV = document.getElementById('btnExportTripsCSV');
const btnTripsGJ = document.getElementById('btnExportTripsGJ');
const btnExportPDF = document.getElementById('btnExportPDF');           // ← nuevo
const btnStartGPSNavigation = document.getElementById('btnStartGPSNavigation');
const summaryTrips = document.getElementById('summaryTrips');
const daysPanel = document.getElementById('daysPanel');

const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const statsEl = document.getElementById('stats');
const etaCanvas = document.getElementById('etaCanvas');
const ctx = etaCanvas.getContext('2d');

const concurrencyEl = document.getElementById('concurrency');
const usePhasesEl = document.getElementById('usePhases');
const useKEl = document.getElementById('useK');
const kValueEl = document.getElementById('kValue');
const useTableEl = document.getElementById('useTable');
const btnClearCache = document.getElementById('btnClearCache');
const optIterMaxEl = document.getElementById('optIterMax');
const optTimeMsEl = document.getElementById('optTimeMs');

const markers = L.markerClusterGroup({ showCoverageOnHover: false, spiderfyOnEveryZoom: false, spiderfyDistanceMultiplier: 1.25, removeOutsideVisibleBounds: true, chunkedLoading: true });
map.addLayer(markers);
let allMarkers = [];
let anomalies = new Set();

const tripLayers = new Map();
const walkLayers = new Map();

const OSRM_URL = 'https://router.project-osrm.org';
const osrmStatus = document.getElementById('osrmStatus');
const osrmCacheMem = new Map();

const stats = { edgeCalls: 0, polylineCalls: 0, tableCalls: 0, memHits: 0, lsHits: 0, fallbacks: 0 };
function renderStats()//Actualiza las estadísticas de llamadas a OSRM (aristas, caché, etc.) 
{
    statsEl.innerHTML = '' +
        `<div>Aristas (route):</div><div><b>${stats.edgeCalls}</b></div>` +
        `<div>Polilíneas:</div><div><b>${stats.polylineCalls}</b></div>` +
        `<div>Matriz (table):</div><div><b>${stats.tableCalls}</b></div>` +
        `<div>Cache MEM:</div><div><b>${stats.memHits}</b></div>` +
        `<div>Cache LS:</div><div><b>${stats.lsHits}</b></div>` +
        `<div>Fallbacks:</div><div><b>${stats.fallbacks}</b></div>`;
}
//lsGet y lsSet guardan y leen datos en el navegador (localStorage) para no repetir llamadas
function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }


function edgeKey(a, b) //Crea una clave única para cada tramo entre dos puntos
{ const r6 = x => Number(x).toFixed(6); return `${r6(a[1])},${r6(a[0])}|${r6(b[1])},${r6(b[0])}`; }

const prog = { total: 0, done: 0, t0: 0, etaHist: [] };
function fmt(ms) { if (!isFinite(ms) || ms <= 0) return '…'; const s = Math.ceil(ms / 1000); const m = Math.floor(s / 60), ss = s % 60; return `${m}:${(ss < 10 ? '0' : '') + ss}`; }
function progressReset() { prog.total = 0; prog.done = 0; prog.t0 = Date.now(); prog.etaHist = []; progressFill.style.width = '0%'; progressText.textContent = '0 / 0 — ETA …'; drawETA(); }
function progressAdd(n) { prog.total += n; progressRender(); }
function progressDone(n) { prog.done += n; if (prog.done > prog.total) prog.total = prog.done; progressRender(); }
function progressRender() { const pct = (prog.total ? (prog.done / prog.total) * 100 : 0); const now = Date.now(); const elapsed = now - (prog.t0 || now); const eta = (prog.done > 0 && prog.total > prog.done) ? (elapsed / prog.done) * (prog.total - prog.done) : 0; progressFill.style.width = Math.max(0, Math.min(100, pct)).toFixed(1) + '%'; progressText.textContent = `${prog.done} / ${prog.total} — ETA ${fmt(eta)}`; if (eta > 0) { prog.etaHist.push(eta); if (prog.etaHist.length > 240) prog.etaHist.shift(); } drawETA(); }
function drawETA() {
    const w = etaCanvas.width, h = etaCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!prog.etaHist.length) {
        ctx.fillStyle = '#aaa';
        ctx.font = '12px system-ui';
        ctx.fillText('Sin datos', 12, 20);
        return;
    }

    const max = Math.max(...prog.etaHist) * 1.08; // margen superior
    const min = Math.min(...prog.etaHist) * 0.92;
    const pad = 12;
    const n = prog.etaHist.length;

    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#34d399';
    ctx.shadowBlur = 8;
    ctx.beginPath();

    for (let i = 0; i < n; i++) {
        const x = pad + (w - 2 * pad) * (i / (n - 1));
        const v = prog.etaHist[i];
        const y = h - pad - ((v - min) / (max - min || 1)) * (h - 2 * pad);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Etiqueta final más clara
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#166534';
    ctx.font = 'bold 12px system-ui';
    const last = prog.etaHist[n - 1];
    ctx.fillText('ETA ahora: ' + fmt(last), 12, h - 6);
}
let MAX_CONCURRENCY = 8;
let running = 0; const queue = [];
function setConcurrency(n) { MAX_CONCURRENCY = Math.max(1, Math.min(16, parseInt(n) || 8)); }
function schedule(task) { return new Promise((resolve, reject) => { const job = async () => { try { running++; const r = await task(); resolve(r); } catch (e) { reject(e); } finally { running--; pump(); } }; queue.push(job); pump(); }); }
function pump() { while (running < MAX_CONCURRENCY && queue.length) { const j = queue.shift(); j(); } }

function haversineKm(a, b)//Calcula distancia en km entre dos puntos (fórmula matemática) 
{ const R = 6371.0088; const toRad = x => x * Math.PI / 180; const [lat1, lon1] = a, [lat2, lon2] = b; const dphi = toRad(lat2 - lat1), dl = toRad(lon2 - lon1); const p1 = toRad(lat1), p2 = toRad(lat2); const s = Math.sin(dphi / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2; return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)); }

function travelMinH(a, b, Vkmh) //Convierte distancia en minutos asumiendo 90 km/h
{ const d = haversineKm(a, b); return { km: d, min: (d / Vkmh) * 60 }; }

function walkMin2(walkKm2) //Calcula minutos caminando (ida + vuelta)
{ const Vw = Math.max(0.1, parseFloat(walkSpeedEl.value) || 3.5); return (walkKm2 / Vw) * 60; }

async function osrmEdge(a, b) {
    const k = edgeKey(a, b);
    if (osrmCacheMem.has(k)) { stats.memHits++; renderStats(); return osrmCacheMem.get(k); }
    const lsk = 'osrm_edge_' + k; const hit = lsGet(lsk); if (hit && typeof hit.km === 'number' && typeof hit.min === 'number') { osrmCacheMem.set(k, hit); stats.lsHits++; renderStats(); return hit; }
    progressAdd(1);
    const coords = `${a[1]},${a[0]};${b[1]},${b[0]}`;
    const url = `${OSRM_URL}/route/v1/driving/${coords}?overview=false&annotations=distance,duration`;
    try {
        const out = await schedule(async () => {
            const res = await fetch(url);
            if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
            const j = await res.json();
            if (j.code !== 'Ok' || !j.routes || !j.routes[0]) throw new Error('OSRM bad response');
            const r = j.routes[0];
            const obj = { km: (r.distance || 0) / 1000, min: (r.duration || 0) / 60 };
            stats.edgeCalls++; osrmCacheMem.set(k, obj); lsSet(lsk, obj); renderStats(); return obj;
        });
        return out;
    } catch (e) {
        const hv = haversineKm(a, b); const obj = { km: hv, min: (hv / 90) * 60 };
        stats.fallbacks++; osrmCacheMem.set(k, obj); lsSet(lsk, obj); renderStats(); return obj;
    } finally { progressDone(1); }
}

async function osrmPolyline(coords) {
    progressAdd(1);
    const q = coords.map(c => `${c[1]},${c[0]}`).join(';');
    const url = `${OSRM_URL}/route/v1/driving/${q}?overview=full&geometries=geojson`;
    try {
        const out = await schedule(async () => {
            const res = await fetch(url);
            if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
            const j = await res.json();
            if (j.code !== 'Ok' || !j.routes || !j.routes[0]) throw new Error('OSRM bad response');
            const geom = j.routes[0].geometry; stats.polylineCalls++; renderStats();
            return geom.coordinates.map(c => [c[1], c[0]]);
        });
        return out;
    } catch (e) { stats.fallbacks++; renderStats(); return coords.map(c => [c[0], c[1]]); }
    finally { progressDone(1); }
}

async function osrmTable(coords) {
    progressAdd(1);
    const q = coords.map(c => `${c[1]},${c[0]}`).join(';');
    const url = `${OSRM_URL}/table/v1/driving/${q}?annotations=distance,duration`;
    try {
        const out = await schedule(async () => {
            const res = await fetch(url);
            if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
            const j = await res.json();
            if (j.code !== 'Ok' || !j.durations) throw new Error('OSRM table bad response');
            stats.tableCalls++; renderStats();
            return { durations: j.durations, distances: j.distances || null };
        });
        return out;
    } catch (e) { stats.fallbacks++; renderStats(); return null; }
    finally { progressDone(1); }
}

function getColor(anomRaw)//Devuelve color según el tipo de anomalía 
{
    const a = (anomRaw || '').toString().trim().toUpperCase();
    if (!a) return '#1f78b4';
    if (a.includes('SERVICIO SIN USO')) return '#e41a1c';
    if (a.includes('NO HAY MEDIDOR')) return '#7f7f7f';
    if (a.includes('CASA CERRADA')) return '#ff7f00';
    if (a.includes('COMUNICACION INTERRUMPIDA')) return '#6a3d9a';
    if (a.includes('ERROR AL INTERROGAR')) return '#e377c2';
    if (a.includes('FUERA DE RUTA')) return '#a6cee3';
    if (a.includes('RUTA INCOMPLETA')) return '#fb9a99';
    if (a.includes('P. INFRARROJO') || a.includes('MED. DANADO') || a.includes('MEDIDOR DANADO')) return '#b15928';
    return '#2ca02c';
}
function makeDot(color) //Crea el icono pequeño de cada punto en el mapa
{ return L.divIcon({ className: 'dot-icon', html: `<span class=\"dot\" style=\"background:${color}\"></span>`, iconSize: [12, 12] }); }

(function renderLegend() {
    const items = [
        ['SERVICIO SIN USO', getColor('SERVICIO SIN USO')],
        ['NO HAY MEDIDOR', getColor('NO HAY MEDIDOR')],
        ['CASA CERRADA', getColor('CASA CERRADA')],
        ['COMUNICACION INTERRUMPIDA', getColor('COMUNICACION INTERRUMPIDA')],
        ['ERROR AL INTERROGAR', getColor('ERROR AL INTERROGAR')],
        ['FUERA DE RUTA', getColor('FUERA DE RUTA')],
        ['RUTA INCOMPLETA', getColor('RUTA INCOMPLETA')],
        ['OTRAS / SIN ANOMALIA', getColor('')]
    ];
    items.forEach(([label, color]) => { const sw = document.createElement('span'); sw.className = 'swatch'; sw.style.background = color; const tx = document.createElement('span'); tx.textContent = label; legendEl.appendChild(sw); legendEl.appendChild(tx); });
})();

const normalize = s => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s._]/g, '').toUpperCase().trim();
const COLMAP = new Map([
    ['RPU', ['RPU', 'CUENTA_RPU', 'RPUCUENTA', 'NO_RPU', 'RPU_']],
    ['CUENTA', ['CUENTA', 'CODCUENTA', 'NUMEROCUENTA']],
    ['NOMBRE', ['NOMBRE', 'NOM', 'CLIENTE', 'RAZONSOCIAL']],
    ['DIRECCION', ['DIRECCION', 'DOMICILIO', 'DIRECCIONCOMPLETA', 'DOM']],
    ['MEDIDOR', ['MEDIDOR', 'NO_MEDIDOR', 'NOMEDIDOR', 'NUMEROMEDIDOR']],
    ['CODIGOMEDIDOR', ['CODIGOMEDIDOR', 'CODMED', 'COD_MEDIDOR', 'CODIGO_MEDIDOR']],
    ['LOTEMEDIDOR', ['LOTEMEDIDOR', 'LOTE_MEDIDOR', 'LOTE']],
    ['ANOMALIA', ['ANOMALIA', 'ANOMALIAS', 'ANOM']],
    ['OBSERVACION', ['OBSERVACION', 'OBSERVACIONES', 'OBS']],
    ['LATITUD', ['LATITUD', 'LAT', 'Y']],
    ['LONGITUD', ['LONGITUD', 'LON', 'LNG', 'X']],
    ['WALK_M', ['WALK_M', 'WALKM', 'DISTANCIA_PIE_M', 'CAMINATA_M', 'PIE_M']],
    ['WALK_KM', ['WALK_KM', 'WALKKM', 'DISTANCIA_PIE_KM', 'CAMINATA_KM', 'PIE_KM']]
]);
function buildHeaderMap(headers)//Detecta automáticamente los nombres de columnas
{
    const nh = headers.map(h => normalize(h));
    const out = {}; for (const k of COLMAP.keys()) out[k] = null; for (let i = 0; i < nh.length; i++) { for (const [canon, vars] of COLMAP.entries()) { if (vars.includes(nh[i])) { out[canon] = headers[i]; break; } } if (!Object.values(out).includes(headers[i])) { const kn = normalize(headers[i]); if (COLMAP.has(kn)) out[kn] = headers[i]; } } return out;
}

function parseCSV(file) { return new Promise((resolve, reject) => { Papa.parse(file, { header: true, skipEmptyLines: true, complete: r => resolve(r.data), error: reject }); }); }
function parseXLSX(file) { return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = e => { try { const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' }); const ws = wb.Sheets[wb.SheetNames[0]]; resolve(XLSX.utils.sheet_to_json(ws, { defval: '' })); } catch (err) { reject(err) } }; fr.onerror = reject; fr.readAsArrayBuffer(file); }); }

async function handleFile(file) {
    // LIMPIEZA AGRESIVA
    clearTrips();
    if (markers) markers.clearLayers();
    allMarkers = [];
    anomalies = new Set();
    filtersEl.innerHTML = '';
    qEl.value = '';
    qMedEl.value = '';
    countEl.textContent = '';
    dropsEl.textContent = '';

    stats.edgeCalls = 0; stats.polylineCalls = 0; stats.tableCalls = 0; stats.memHits = 0; stats.lsHits = 0; stats.fallbacks = 0;
    renderStats();

    const ext = (file.name.split('.').pop() || '').toLowerCase();
    let rows = [];
    try {
        if (ext === 'csv') rows = await parseCSV(file);
        else if (ext === 'xlsx' || ext === 'xls') rows = await parseXLSX(file);
        else throw new Error('Formato no soportado');
    } catch (e) {
        alert('Error al leer archivo: ' + e.message);
        return;
    }

    if (!rows.length) {
        alert('El archivo está vacío');
        return;
    }

    const headers = Object.keys(rows[0] || {});
    const hmap = buildHeaderMap(headers);

    const required = ['RPU', 'NOMBRE', 'DIRECCION', 'LATITUD', 'LONGITUD'];
    const missing = required.filter(k => !hmap[k]);
    if (missing.length) {
        alert('Faltan columnas: ' + missing.join(', '));
        return;
    }

    let dropped = 0;
    const layer = L.layerGroup();

    rows.forEach((r, idx) => {
        const lat = parseFloat(r[hmap['LATITUD']]);
        const lon = parseFloat(r[hmap['LONGITUD']]);
        if (!isFinite(lat) || !isFinite(lon)) {
            dropped++;
            return;
        }

        const props = {
            Rpu: r[hmap['RPU']] || '',
            Nombre: r[hmap['NOMBRE']] || '',
            Direccion: r[hmap['DIRECCION']] || '',
            Medidor: hmap['MEDIDOR'] ? r[hmap['MEDIDOR']] : '',
            CodigoMedidor: hmap['CODIGOMEDIDOR'] ? r[hmap['CODIGOMEDIDOR']] : '',
            LoteMedidor: hmap['LOTEMEDIDOR'] ? r[hmap['LOTEMEDIDOR']] : '',
            Anomalia: hmap['ANOMALIA'] ? r[hmap['ANOMALIA']] : '',
            Observacion: hmap['OBSERVACION'] ? r[hmap['OBSERVACION']] : ''
        };

        let walkKm2 = 0;
        if (hmap['WALK_KM']) {
            const v = parseFloat(r[hmap['WALK_KM']]);
            if (isFinite(v) && v > 0) walkKm2 = 2 * v;
        }

        const color = getColor(props.Anomalia);
        const m = L.marker([lat, lon], { icon: makeDot(color) });

        m.__anom = (props.Anomalia || '').toString().trim().toUpperCase();
        m.__text = `${props.Rpu} ${props.Nombre} ${props.Direccion}`.toLowerCase();
        m.__props = props;
        m.__walkKm2 = walkKm2;
        m.__id = idx;

        allMarkers.push(m);
        layer.addLayer(m);
    });

    markers.addLayer(layer);

    // FORZAR ACTUALIZACIÓN DEL MAPA
    setTimeout(() => {
        if (allMarkers.length > 0) {
            try {
                map.fitBounds(markers.getBounds(), { padding: [50, 50] });
            } catch (e) {
                map.setView([21.98, -98.99], 14);
            }
        } else {
            map.setView([21.98, -98.99], 14);
        }
        map.invalidateSize();
    }, 150);

    renderFilters();
    updateCount();
    if (dropped) dropsEl.textContent = `Filas sin coordenadas: ${dropped}`;
}

function renderFilters() //Crea los filtros por anomalía
{ filtersEl.innerHTML = ''; const sorted = Array.from(anomalies).sort(); if (!sorted.includes('')) sorted.unshift(''); sorted.forEach(an => { const id = 'chk_' + (an ? an.replace(/[^A-Z0-9]+/gi, '_') : 'SIN'); const label = an || 'OTRAS / SIN ANOMALIA'; const color = getColor(an); const div = document.createElement('label'); div.innerHTML = `<input type=\"checkbox\" id=\"${id}\" data-anom=\"${an}\" checked> <span class=\"swatch\" style=\"background:${color}\"></span> ${label}`; filtersEl.appendChild(div); div.querySelector('input').addEventListener('change', applyFilter); }); }

function applyFilter()//Filtra puntos por búsqueda o anomalía 
{
    const q = (qEl.value || '').trim().toLowerCase();
    const qMed = (qMedEl.value || '').trim().toLowerCase();
    const allowed = new Set(Array.from(filtersEl.querySelectorAll('input[type=\"checkbox\"]')).filter(cb => cb.checked).map(cb => cb.getAttribute('data-anom') || ''));
    markers.clearLayers();
    const filtered = allMarkers.filter(m => {
        const anKey = (m.__anom || '').toUpperCase() || '';
        if (!allowed.has(anKey)) return false;
        if (q && !m.__text.includes(q)) return false;
        if (qMed && !(m.__medcode || '').includes(qMed))
            return false;
        return true;
    });
    markers.addLayers(filtered);
    updateCount(); setTimeout(() => map.invalidateSize(), 10);
}

function updateCount() { const total = allMarkers.length; const visible = markers.getLayers().length; countEl.textContent = `Mostrando ${visible.toLocaleString()} de ${total.toLocaleString()} puntos`; }

btnToggleAll.addEventListener('click', () => {
    const cbs = Array.from(filtersEl.querySelectorAll('input[type=\"checkbox\"]'));
    if (!cbs.length) return;
    const allChecked = cbs.every(cb => cb.checked);
    cbs.forEach(cb => cb.checked = !allChecked); applyFilter();
});
btnMedGo.addEventListener('click', () => { const needle = (qMedEl.value || '').trim().toLowerCase(); if (!needle) { applyFilter(); return; } const matches = allMarkers.filter(m => (m.__medcode || '') === needle); if (matches.length === 1) { const m = matches[0]; map.setView(m.getLatLng(), Math.max(map.getZoom(), 16)); m.openPopup(); } else if (matches.length > 1) { const fg = L.featureGroup(matches); try { map.fitBounds(fg.getBounds(), { padding: [20, 20] }); } catch (e) { } } else { applyFilter(); } });
fileInput.addEventListener('change', () => { const f = fileInput.files && fileInput.files[0]; if (f) handleFile(f); });
btnClear.addEventListener('click', () => { qEl.value = ''; applyFilter(); });
qEl.addEventListener('input', () => { applyFilter(); });
qMedEl.addEventListener('input', () => { applyFilter(); });
btnClearMap.addEventListener('click', () => { clearTrips(); markers.clearLayers(); allMarkers = []; anomalies = new Set(); filtersEl.innerHTML = ''; qEl.value = ''; qMedEl.value = ''; countEl.textContent = ''; dropsEl.textContent = ''; setTimeout(() => map.invalidateSize(), 10); });
btnResetView.addEventListener('click', () => { try { map.fitBounds(markers.getBounds(), { padding: [20, 20] }); } catch (e) { map.setView([21.981055, -98.998532], 11); } setTimeout(() => map.invalidateSize(), 10); });

function getVisibleNodes()//Devuelve solo los puntos visibles en el mapa para rutear 
{
    const arr = markers.getLayers().filter(l => typeof l.getLatLng === 'function');
    const defM = Math.max(0, parseFloat(walkDefaultEl.value) || 0);
    return arr.map((m, i) => ({ id: m.__id ?? i, lat: m.getLatLng().lat, lon: m.getLatLng().lng, props: m.__props || {}, walkKm2: (m.__walkKm2 && m.__walkKm2 > 0) ? m.__walkKm2 : (defM > 0 ? 2 * (defM / 1000) : 0) }));
    //Obtiene todos los puntos que están visibles en el mapa después de filtrar. 
}

function greedyHaversine(nodes) {
    const start = [21.981055, -98.998532];
    const V = 90;
    const DW = parseFloat(dwellEl.value) || 0;
    const BUD = 390;
    const DIRECTION_PENALTY = 2.0; // minutos extra por cambio brusco

    // Detectar caminata (igual)
    let processedNodes = autoDetectWalking(nodes, 80);
    const sortedNodes = [...processedNodes].sort((a, b) => {
        const angleA = Math.atan2(a.lat - start[0], a.lon - start[1]);
        const angleB = Math.atan2(b.lat - start[0], b.lon - start[1]);
        if (Math.abs(angleA - angleB) < 0.1) {
            return haversineKm(start, [a.lat, a.lon]) - haversineKm(start, [b.lat, b.lon]);
        }
        return angleA - angleB;
    });

    const remaining = new Set(sortedNodes.map((_, i) => i));
    const trips = [];
    const unassigned = [];

    while (remaining.size) {
        let seq = [];
        let timeMin = 0;
        let cur = start;
        let prevAngle = null; // guardar la dirección anterior

        while (remaining.size) {
            let bestIdx = null;
            let bestAdd = Infinity;

            remaining.forEach(i => {
                const p = sortedNodes[i];
                const tr = travelMinH(cur, [p.lat, p.lon], V);
                const w = walkMin2(p.walkKm2);
                const back = travelMinH([p.lat, p.lon], start, V).min;
                let add = tr.min + w + DW + back;

                // Penalización por cambio de dirección
                if (prevAngle !== null) {
                    const currentAngle = Math.atan2(p.lat - cur[0], p.lon - cur[1]);
                    const angleDiff = Math.abs(currentAngle - prevAngle);
                    // Normalizar a [0, π]
                    const diff = Math.min(angleDiff, 2*Math.PI - angleDiff);
                    if (diff > Math.PI / 2) { // > 90°
                        add += DIRECTION_PENALTY;
                    }
                }

                if (timeMin + add <= BUD && add < bestAdd) {
                    bestAdd = add;
                    bestIdx = i;
                }
            });

            if (bestIdx === null) break;

            const p = sortedNodes[bestIdx];
            const tr = travelMinH(cur, [p.lat, p.lon], V);
            const w = walkMin2(p.walkKm2);

            // Actualizar ángulo previo
            prevAngle = Math.atan2(p.lat - cur[0], p.lon - cur[1]);

            timeMin += tr.min + w + DW;
            seq.push(p);
            cur = [p.lat, p.lon];
            remaining.delete(bestIdx);
        }

        if (seq.length) {
            const back = travelMinH(cur, start, V);
            timeMin += back.min;
            trips.push({ seq });
        } else if (remaining.size) {
            const first = remaining.values().next().value;
            unassigned.push(sortedNodes[first]);
            remaining.delete(first);
        }
    }

    return { trips, unassigned };
}

function autoDetectWalking(nodes, maxWalkMeters = 80) {
    const result = nodes.map(n => ({ ...n, walkKm2: 0 }));

    for (let i = 0; i < result.length - 1; i++) {
        const a = result[i];
        const b = result[i + 1];
        const dist = haversineKm([a.lat, a.lon], [b.lat, b.lon]) * 1000;

        if (dist < maxWalkMeters) {
            const walkKm = dist / 1000;
            a.walkKm2 = Math.max(a.walkKm2 || 0, walkKm * 2); // ida y vuelta
            b.walkKm2 = Math.max(b.walkKm2 || 0, walkKm * 2);
        }
    }
    return result;
}

function buildNeighborMap(seq, K) //Crea lista de vecinos cercanos (para 2-opt rápido)
{
    const m = new Map();
    for (let i = 0; i < seq.length; i++) {
        const a = seq[i];
        const dists = [];
        for (let j = 0; j < seq.length; j++) {
            if (i === j) continue;
            const b = seq[j];
            const d = haversineKm([a.lat, a.lon], [b.lat, b.lon]);
            dists.push([j, d]);
        }
        dists.sort((x, y) => x[1] - y[1]);
        const set = new Set(dists.slice(0, Math.min(K, dists.length)).map(x => seq[x[0]].id));
        m.set(a.id, set);
    }
    return m;
}

function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

async function twoOptTable(seq, idxMap, mat, iterMax, timeMs, stopInfo)//Mejora la ruta usando matriz de OSRM (más preciso)
{
    const n = seq.length; if (n < 3) { stopInfo.reason = 'short'; return seq.slice(); }
    let route = seq.slice(); let improved = true, iter = 0; const t0 = nowMs();
    const dur = (A, B) => mat[idxMap(A)][idxMap(B)];
    while (improved && iter < iterMax && (nowMs() - t0) < timeMs) {
        improved = false; iter++;
        for (let i = 0; i < n - 1 && (nowMs() - t0) < timeMs; i++) {
            for (let k = i + 1; k < n && (nowMs() - t0) < timeMs; k++) {
                const A = (i === 0) ? 'START' : route[i - 1].id;
                const B = route[i].id;
                const C = route[k].id;
                const D = (k === n - 1) ? 'START' : route[k + 1].id;
                const before = (A === 'START' ? dur('START', B) : dur(A, B)) + (D === 'START' ? dur(C, 'START') : dur(C, D));
                const after = (A === 'START' ? dur('START', C) : dur(A, C)) + (D === 'START' ? dur(B, 'START') : dur(B, D));
                if (after + 1e-6 < before) { const seg = route.slice(i, k + 1).reverse(); route.splice(i, k - i + 1, ...seg); improved = true; break; }
            }
            if (improved) break;
        }
    }
    stopInfo.iter = iter;
    stopInfo.ms = Math.round(nowMs() - t0);
    stopInfo.reason = (!improved && iter < iterMax && stopInfo.ms < timeMs) ? 'no_improve' : (iter >= iterMax ? 'iter' : (stopInfo.ms >= timeMs ? 'time' : 'done'));
    return route;
}

async function twoOptOSRM(seq, start, useK, neigh, iterMax, timeMs, stopInfo) {
    const n = seq.length;
    if (n < 3) { stopInfo.reason = 'short'; return seq.slice(); }
    let route = seq.slice();
    let improved = true, iter = 0;
    const t0 = nowMs();
    const DIRECTION_PENALTY = 2.0;

    while (improved && iter < iterMax && (nowMs() - t0) < timeMs) {
        improved = false;
        iter++;
        for (let i = 0; i < n - 1 && (nowMs() - t0) < timeMs; i++) {
            for (let k = i + 1; k < n && (nowMs() - t0) < timeMs; k++) {
                const A = (i === 0) ? null : route[i - 1];
                const B = route[i];
                const C = route[k];
                const D = (k === n - 1) ? null : route[k + 1];

                if (useK) {
                    const NB = neigh.get(B.id);
                    const NA = A ? neigh.get(A.id) : null;
                    const ND = D ? neigh.get(D.id) : null;
                    const cond = (NB && NB.has(C.id)) || (NA && NA.has(C.id)) || (ND && ND.has(B.id));
                    if (!cond) continue;
                }

                // Calcular tiempos antes y después (igual que antes)
                const before = (A ? (await osrmEdge([A.lat, A.lon], [B.lat, B.lon])).min : 0)
                             + (D ? (await osrmEdge([C.lat, C.lon], [D.lat, D.lon])).min : 0);
                const after = (A ? (await osrmEdge([A.lat, A.lon], [C.lat, C.lon])).min : (await osrmEdge(start, [C.lat, C.lon])).min)
                             + (D ? (await osrmEdge([B.lat, B.lon], [D.lat, D.lon])).min : (await osrmEdge([B.lat, B.lon], start)).min);

                // Penalización por cambio de dirección en los nuevos segmentos
                let penaltyBefore = 0, penaltyAfter = 0;
                if (A) {
                    const angleA = Math.atan2(B.lat - A.lat, B.lon - A.lon);
                    const angleB = Math.atan2(C.lat - B.lat, C.lon - B.lon);
                    const diff = Math.min(Math.abs(angleB - angleA), 2*Math.PI - Math.abs(angleB - angleA));
                    if (diff > Math.PI/2) penaltyBefore += DIRECTION_PENALTY;
                }
                if (D) {
                    const angleC = Math.atan2(D.lat - C.lat, D.lon - C.lon);
                    const angleD = Math.atan2(B.lat - D.lat, B.lon - D.lon);
                    const diff = Math.min(Math.abs(angleD - angleC), 2*Math.PI - Math.abs(angleD - angleC));
                    if (diff > Math.PI/2) penaltyBefore += DIRECTION_PENALTY;
                }
                // ... similar para after (calcular penalización con los nuevos segmentos)

                const beforeTotal = before + penaltyBefore;
                const afterTotal = after + penaltyAfter;

                if (afterTotal + 1e-6 < beforeTotal) {
                    const seg = route.slice(i, k + 1).reverse();
                    route.splice(i, k - i + 1, ...seg);
                    improved = true;
                    break;
                }
            }
            if (improved) break;
        }
    }
    stopInfo.iter = iter;
    stopInfo.ms = Math.round(nowMs() - t0);
    stopInfo.reason = (!improved && iter < iterMax && stopInfo.ms < timeMs) ? 'no_improve' : (iter >= iterMax ? 'iter' : (stopInfo.ms >= timeMs ? 'time' : 'done'));
    return route;
}
async function buildTripsPhased(nodes) {
    const start = [21.981055, -98.998532];
    const DW = Math.max(0, parseFloat(dwellEl.value) || 0);
    const pre = greedyHaversine(nodes);
    const trips = [];
    const unassigned = pre.unassigned;
    osrmStatus.textContent = 'calculando (fase OSRM)…';

    for (const t of pre.trips) {
        let seq = t.seq;
        const useK = !!useKEl.checked;
        const K = Math.max(3, Math.min(50, parseInt(kValueEl.value) || 10));
        const neigh = useK ? buildNeighborMap(seq, K) : null;
        const useTable = !!useTableEl.checked && seq.length > 0;
        const iterMax = Math.max(50, Math.min(2000, parseInt(optIterMaxEl.value) || 300));
        const timeMs = Math.max(100, Math.min(60000, parseInt(optTimeMsEl.value) || 2500));
        let idxMap = null;
        let matDur = null;
        let matDist = null;
        const stopInfo = { reason: '', iter: 0, ms: 0 };

        if (useTable) {
            const coords = [start, ...seq.map(p => [p.lat, p.lon])];
            const table = await osrmTable(coords);
            if (table && table.durations) {
                matDur = table.durations;
                matDist = table.distances || null;
                idxMap = (id) => (id === 'START' ? 0 : seq.findIndex(x => x.id === id) + 1);
                if (cb2opt.checked && seq.length >= 3) {
                    seq = await twoOptTable(seq, idxMap, matDur, iterMax, timeMs, stopInfo);
                }
            } else if (cb2opt.checked && seq.length >= 3) {
                seq = await twoOptOSRM(seq, start, useK, neigh, iterMax, timeMs, stopInfo);
            }
        } else if (cb2opt.checked && seq.length >= 3) {
            seq = await twoOptOSRM(seq, start, useK, neigh, iterMax, timeMs, stopInfo);
        }

        // === CÁLCULO FINAL SEGURO DEL TIEMPO ===
        let trip = {
            points: [],
            timeMin: 0,
            distKm: 0,
            line: [],
            walkKm2Total: 0,
            walkMin2Total: 0,
            optStop: stopInfo
        };

        let prev = start;
        const pathCoords = [start];

        for (let idx = 0; idx < seq.length; idx++) {
            const p = seq[idx];
            let e;

            if (matDur) {
                const ia = (prev === start) ? 0 : idxMap(seq[idx - 1].id);
                const ib = idxMap(p.id);
                e = { 
                    min: matDur[ia][ib] || 0, 
                    km: matDist ? (matDist[ia][ib] || 0) / 1000 : haversineKm(prev, [p.lat, p.lon])
                };
            } else {
                e = await osrmEdge(prev, [p.lat, p.lon]);
            }

            const w2 = p.walkKm2 || 0;
            const wMin = walkMin2(w2);

            trip.timeMin += e.min + wMin + DW;
            trip.distKm += e.km;
            trip.walkKm2Total += w2;
            trip.walkMin2Total += wMin;
            trip.points.push({ ...p, seq: idx + 1, timeFromPrev: e.min });

            pathCoords.push([p.lat, p.lon]);
            prev = [p.lat, p.lon];
        }

        // Regreso final (siempre calculado al final)
        if (seq.length) {
            let backE;
            if (matDur) {
                const lastIdx = idxMap(seq[seq.length - 1].id);
                backE = { 
                    min: matDur[lastIdx][0] || 0, 
                    km: matDist ? (matDist[lastIdx][0] || 0) / 1000 : haversineKm(prev, start)
                };
            } else {
                backE = await osrmEdge(prev, start);
            }
            trip.timeMin += backE.min;
            trip.distKm += backE.km;
            pathCoords.push(start);
        }

        const poly = await osrmPolyline(pathCoords);
        trip.line = poly;
        trips.push(trip);
    }

    return { trips, unassigned };
}

function clearTrips() {
    tripLayers.forEach(g => map.removeLayer(g));
    walkLayers.forEach(g => map.removeLayer(g));
    tripLayers.clear(); 
    walkLayers.clear(); 
    daysPanel.innerHTML = '';
    summaryTrips.textContent = '';

    // Desactivar todos los botones de exportar y navegación
    if (btnTripsCSV) btnTripsCSV.disabled = true;
    if (btnTripsGJ) btnTripsGJ.disabled = true;
    if (btnExportPDF) btnExportPDF.disabled = true;
    if (btnStartGPSNavigation) btnStartGPSNavigation.disabled = true;
}

function drawWalkingDashes(points, dayIdx) {
    const g = L.layerGroup();
    points.forEach(p => {
        const w2 = p.walkKm2 || 0;
        if (w2 <= 0) return;

        // Línea de caminata más moderna
        const halfKm = w2 / 2;
        const dLat = halfKm / 111.32;
        const a = [p.lat, p.lon];
        const b = [p.lat + dLat, p.lon];

        L.polyline([a, b], {
            color: '#ff7f00',
            weight: 5.5,
            opacity: 0.9,
            dashArray: '12,5'
        }).addTo(g);

        // Ícono de persona moderno (sin fondo blanco)
        L.marker([p.lat, p.lon], {
            icon: L.divIcon({
                className: '',  // sin fondo
                html: `<div style="font-size:22px; filter: drop-shadow(0 2px 3px rgba(0,0,0,0.3));">🚶‍♂️</div>`,
                iconSize: [28, 28],
                iconAnchor: [14, 14]
            })
        }).addTo(g);

        // Ícono de camioneta moderna (sin fondo blanco)
        L.marker([p.lat - 0.00035, p.lon], {
            icon: L.divIcon({
                className: '',
                html: `<div style="font-size:26px; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.4));">🚐</div>`,
                iconSize: [32, 32],
                iconAnchor: [16, 16]
            })
        }).addTo(g);
    });
    g.addTo(map);
    walkLayers.set(dayIdx, g);
}
function renderTrips(data)//Dibuja las rutas en el mapa, actualiza resumen y panel de días
{
    clearTrips();
    if (!data || !data.trips || !data.trips.length) return;

    const { trips } = data;
    let bounds = [];
    let totalPts = 0;
    let totalMin = 0;
    let totalKm = 0;
    let totalWalkKm2 = 0;
    let totalWalkMin2 = 0;

    trips.forEach((t, di) => {
        const color = routeColors[di % routeColors.length];
        const g = L.layerGroup();
        L.polyline(t.line, { color, weight: 3.5, opacity: 0.95 }).addTo(g);
        t.points.forEach((p, idx) => {
            const num = (idx + 1).toString();
            const anomalyColor = getColor(p.props ? p.props.Anomalia : '');

            const numberIcon = L.divIcon({
                className: 'route-number',
                html: `<div style="background:${anomalyColor}; color:white; width:24px; height:24px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-weight:bold; font-size:13px; border:2px solid white; box-shadow:0 2px 6px rgba(0,0,0,0.4);">${num}</div>`,
                iconSize: [24, 24],
                iconAnchor: [12, 12]
            });

            L.marker([p.lat, p.lon], { icon: numberIcon }).addTo(g);
        });
        t.line.forEach(ll => bounds.push(L.latLng(ll[0], ll[1])));
        g.addTo(map);
        tripLayers.set(di + 1, g);

        totalPts += t.points.length;
        totalMin += (t.timeMin || 0);
        totalKm += (t.distKm || 0);
        totalWalkKm2 += (t.walkKm2Total || 0);
        totalWalkMin2 += (t.walkMin2Total || 0);

        drawWalkingDashes(t.points, di + 1);
    });

    try {
        if (bounds.length) map.fitBounds(L.latLngBounds(bounds), { padding: [20, 20] });
    } catch (e) { }

    daysPanel.innerHTML = '';
    trips.forEach((t, di) => {
    });

    summaryTrips.textContent = `Viajes: ${trips.length} | Puntos: ${totalPts} | Vehículo: ${totalKm.toFixed(1)} km | A pie: ${totalWalkKm2.toFixed(2)} km (${totalWalkMin2.toFixed(1)} min) | Tiempo total: ${totalMin.toFixed(1)} min (incluye regreso)`;

    btnTripsCSV.disabled = false;
    btnTripsGJ.disabled = false;
    btnExportPDF.disabled = false;                    
    btnStartGPSNavigation.disabled = false;           

    // Opcional: también guardar los datos para PDF y GPS
    window.lastRouteData = data;
}

function exportTrips(data)//Genera el archivo CSV y GeoJSON con el itinerario
{
    if (!data || !data.trips || !data.trips.length) {
        btnTripsCSV.disabled = true;
        btnTripsGJ.disabled = true;
        return;
    }

    const start = [21.981055, -98.998532];
    const DW = Math.max(0, parseFloat(dwellEl.value) || 0);
    const Vw = Math.max(0.1, parseFloat(walkSpeedEl.value) || 3.5);

    let csv = 'Dia,Secuencia,RPU,Nombre,Direccion,LAT,LON,Dist_veh_km_desde_anterior,Tiempo_veh_min_desde_anterior,Dwell_min,Walk_km_2way,Walk_min_2way(vel_' + Vw.toFixed(1) + 'kmh),Acumulado_dia_min\n';

    const gj = { type: 'FeatureCollection', features: [] };

    data.trips.forEach((t, di) => {
        let prev = start;
        let cum = 0;

        t.points.forEach((p, idx) => {
            const pr = p.props || {};
            const k = edgeKey(prev, [p.lat, p.lon]);
            const hv = haversineKm(prev, [p.lat, p.lon]);
            const e = (osrmCacheMem.get(k) || lsGet('osrm_edge_' + k) || { km: hv, min: (hv / 90) * 60 });

            const w2 = p.walkKm2 || 0;
            const wMin = (w2 / Vw) * 60;

            cum += e.min + wMin + DW;

            const nom = (pr.Nombre || '').toString().replaceAll('"', '');
            const dir = (pr.Direccion || '').toString().replaceAll('"', '');

            csv += `${di + 1},${idx + 1},"${pr.Rpu ?? ''}","${nom}","${dir}",${p.lat},${p.lon},${e.km.toFixed(3)},${e.min.toFixed(2)},${DW.toFixed(2)},${w2.toFixed(3)},${wMin.toFixed(2)},${cum.toFixed(2)}\n`;

            prev = [p.lat, p.lon];

            gj.features.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
                properties: {
                    Dia: di + 1,
                    Secuencia: idx + 1,
                    RPU: pr.Rpu ?? '',
                    Nombre: pr.Nombre ?? '',
                    Direccion: pr.Direccion ?? '',
                    Walk_km_2way: w2,
                    Walk_min_2way: wMin
                }
            });
        });

        // Regreso final
        const backE = osrmCacheMem.get(edgeKey(prev, start)) || { km: haversineKm(prev, start), min: (haversineKm(prev, start) / 90) * 60 };
        cum += backE.min;

        const ls = [[start[1], start[0]], ...t.points.map(p => [p.lon, p.lat]), [start[1], start[0]]];
        gj.features.push({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: ls },
            properties: { Dia: di + 1 }
        });
    });

    const mk = (data, mime, name, btn) => {
        const blob = new Blob([data], { type: mime });
        const url = URL.createObjectURL(blob);
        btn.onclick = () => {
            const a = document.createElement('a');
            a.href = url;
            a.download = name;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        };
        btn.disabled = false;
    };

    mk(csv, 'text/csv;charset=utf-8', 'RPUS_Viajes_OSRM_SpeedKTable_itinerario.csv', btnTripsCSV);
    mk(JSON.stringify(gj), 'application/json', 'RPUS_Viajes_OSRM_SpeedKTable.geojson', btnTripsGJ);
}

if (btnClearCache) {
    btnClearCache.addEventListener('click', () => { const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('osrm_edge_')) keys.push(k); } keys.forEach(k => localStorage.removeItem(k)); alert('Cache OSRM en localStorage limpiada (' + keys.length + ' entradas).'); });
}

// ==================== PDF ====================
async function exportRoutePDF(data) {
    if (!data || !data.trips || !data.trips.length) {
        alert("Primero genera las rutas");

        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF("portrait", "mm", "a4");

    // --- CABECERA: LOGO + TÍTULO ---
    let y = 8;

    // Logo (izquierda)
    try {
        const logoImg = await fetch('logo-cfe.png')
            .then(res => res.blob())
            .then(blob => new Promise(resolve => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.readAsDataURL(blob);
            }));
        doc.addImage(logoImg, 'PNG', 10, y, 48, 14);
    } catch (e) {
        console.log("Logo no encontrado");
    }

    // Título principal alineado a la derecha
    const xDer = 190; // margen derecho
    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("Comisión Federal de Electricidad", xDer, y + 4, { align: "right" });

    doc.setFontSize(13);
    doc.text("CFE - CIUDAD VALLES", xDer, y + 12, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text("RUTA DE LECTURA DE MEDIDORES", xDer, y + 20, { align: "right" });

    // --- CUADRO DE INFORMACIÓN ---
    y = 38;

    // Fondo gris y borde
    doc.setFillColor(240, 240, 240);
    doc.rect(15, y - 4, 180, 24, "F");
    doc.setDrawColor(180, 180, 180);
    doc.rect(15, y - 4, 180, 24, "S");

    // Fila 1: Lugar (izquierda) y Fecha/Hora (derecha, todo junto)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(0);
    doc.text("Lugar:", 20, y + 2);
    doc.setFont("helvetica", "normal");
    doc.text("Oficina CFE", 45, y + 2);

    // Fecha y hora unidos en una sola cadena, alineada a la derecha
    const fechaStr = new Date().toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const horaStr = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    const fechaHoraStr = `Fecha: ${fechaStr}   Hora: ${horaStr}`;
    doc.setFont("helvetica", "bold");
    doc.text(fechaHoraStr, 190, y + 2, { align: "right" });

    // Fila 2: Inicio (coordenadas) 
    y += 8;
    doc.setFont("helvetica", "bold");
    doc.text("Inicio:", 20, y + 2);
    doc.setFont("helvetica", "normal");
    doc.text("Oficina CFE (21.981055, -98.998532)", 45, y + 2);

    // --- CONTENIDO DE LAS RUTAS ---
    y += 24; // dejar espacio después del recuadro

    data.trips.forEach((trip, dayIndex) => {
        if (y > 240) {
            doc.addPage();
            y = 35;
        }

        // Barra verde
        doc.setFillColor(0, 166, 81);
        doc.rect(15, y - 6, 180, 10, "F");
        doc.setTextColor(255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.text(`RUTA DÍA ${dayIndex + 1} — ${trip.points.length} VISITAS`, 22, y + 1);
        y += 14;

        // Tabla de visitas
        doc.setTextColor(0);
        doc.setFontSize(9);

        // Encabezado de tabla
        doc.setFillColor(230, 230, 230);
        doc.rect(15, y - 4, 180, 8, "F");
        doc.setFont("helvetica", "bold");
        doc.text("Orden", 20, y + 1);
        doc.text("RPU", 38, y + 1);
        doc.text("Nombre", 70, y + 1);
        doc.text("Dirección", 118, y + 1);
        doc.text("Caminata", 172, y + 1);

        y += 8;

        trip.points.forEach((p, i) => {
            if (y > 270) {
                doc.addPage();
                y = 35;
            }

            const pr = p.props || {};
            const orden = String(i + 1).padStart(2, '0');
            const walk = (p.walkKm2 || 0) * 1000;

            if (i % 2 === 0) doc.setFillColor(248, 248, 248);
            else doc.setFillColor(255, 255, 255);
            doc.rect(15, y - 5, 180, 9, "F");

            doc.setFont("helvetica", "normal");
            doc.text(orden, 20, y + 1);
            doc.text(String(pr.Rpu || ''), 38, y + 1);
            doc.text((pr.Nombre || '').substring(0, 24), 70, y + 1);
            const dirText = (pr.Direccion || '').substring(0, 38);
            doc.text(dirText, 118, y + 1);

            // Columna de caminata (más a la derecha y clara)
            if (walk > 5) {
                doc.setTextColor(255, 140, 0);
                doc.setFont("helvetica", "bold");
                doc.text(`Caminar ${walk.toFixed(0)}m`, 172, y + 1);
                doc.setTextColor(0);
                doc.setFont("helvetica", "normal");
            }

            y += 9; y
        });

        y += 10;
        doc.setFont("helvetica", "bold");
        doc.setTextColor(220, 80, 0);
        doc.text("¡ Regresar a la Oficina CFE al finalizar la ruta !", 20, y);
        y += 16;
    });

    // Pie de página
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text("Optimizador de Rutas CFE Valles ", 105, 290, { align: "center" });
    doc.save(`RUTA_CFE_${new Date().toISOString().slice(0, 10)}.pdf`);
}

// Obtiene nombre de calle real usando OSRM
async function getStreetName(lat, lon) {
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&zoom=18`;
        const res = await fetch(url);
        const data = await res.json();
        return data.display_name ? data.display_name.split(',')[0] : 'Calle desconocida';
    } catch (e) {
        return 'Calle desconocida';
    }
}

// ====================BOTON DE PDF====================
if (btnExportPDF) {
    btnExportPDF.addEventListener('click', () => {
        const data = window.lastRouteData; // Guardaremos la última ruta
        if (data) exportRoutePDF(data);
        else alert("Primero genera las rutas");

    });
}

if (btnBuildTrips) {
    btnBuildTrips.addEventListener('click', async () => {
        setConcurrency(concurrencyEl.value);
        const nodes = getVisibleNodes(); if (!nodes.length) { alert('No hay puntos visibles para rutar. Ajusta filtros/búsqueda o carga un archivo.'); return; }
        try { osrmStatus.textContent = 'conectando…'; const ping = await fetch(`${OSRM_URL}/route/v1/driving/-98.998532,21.981055;-98.9900,21.9800?overview=false`); if (!ping.ok) throw new Error('OSRM no disponible'); osrmStatus.textContent = 'ok'; } catch (e) { osrmStatus.textContent = 'OSRM fuera de línea (usando fallback Haversine)'; }
        progressReset();
        const data = await buildTripsPhased(nodes);
        renderTrips(data); exportTrips(data);
        window.lastRouteData = data;

    });
}

// ==================== NAVEGACIÓN GPS MEJORADA (paso a paso) ====================
let currentStep = 0;
let allSteps = [];
let watchId = null;
let navMap = null;
let carMarker = null;
let routePolyline = null;
let isNavigating = false;

async function startGPSNavigation(data) {
    if (!data || !data.trips || !data.trips.length) {
        alert("Primero genera las rutas");
        return;
    }

    const navScreen = document.getElementById('navigationScreen');
    if (!navScreen) {
        alert("No se encuentra el contenedor #navigationScreen");
        return;
    }
    navScreen.style.display = 'flex';
    isNavigating = true;

    allSteps = [];
    currentStep = 0;

    const start = [21.981055, -98.998532];
    const points = data.trips[0].points; // primer día

    // Construir cadena de coordenadas: origen + puntos + origen (regreso)
    const coordsStr = `${start[1]},${start[0]};${points.map(p => `${p.lon},${p.lat}`).join(';')};${start[1]},${start[0]}`;
    const url = `${OSRM_URL}/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&steps=true&annotations=true`;

    try {
        const res = await fetch(url);
        const routeData = await res.json();

        if (routeData.code !== 'Ok' || !routeData.routes[0]) throw new Error("No se pudo obtener la ruta");

        const leg = routeData.routes[0].legs[0];
        const steps = leg.steps;

        let pointIndex = 0;

        for (let i = 0; i < steps.length; i++) {
            const step = steps[i];
            const maneuver = step.maneuver;
            const streetName = step.name || 'la calle';
            let text = "";

            const type = maneuver.type;
            const modifier = maneuver.modifier ? ` ${maneuver.modifier}` : "";
            const distance = step.distance ? Math.round(step.distance) : 0;
            const distText = distance > 0 ? `Avanza ${distance} metros.` : '';

            switch (type) {
                case 'depart':
                    text = `Inicia en ${streetName}. ${distText}`;
                    break;
                case 'turn':
                    text = `Gira${modifier} por ${streetName}. ${distText}`;
                    break;
                case 'new name':
                    text = `Continúa por ${streetName}. ${distText}`;
                    break;
                case 'fork':
                    text = `Mantente${modifier} en ${streetName}. ${distText}`;
                    break;
                case 'merge':
                    text = `Incorpórate${modifier} a ${streetName}. ${distText}`;
                    break;
                case 'roundabout':
                    text = `Toma la salida ${maneuver.exit || ''} de la glorieta hacia ${streetName}. ${distText}`;
                    break;
                case 'arrive':
                    text = `Llegaste al destino final. Regresa a la Oficina CFE.`;
                    break;
                default:
                    text = `Continúa por ${streetName}. ${distText}`;
            }

            // Detectar si este paso corresponde a un RPU (por cercanía)
            const stepEnd = step.geometry.coordinates[step.geometry.coordinates.length - 1];
            const targetLat = stepEnd[1];
            const targetLon = stepEnd[0];

            let rpuText = '';
            for (let j = 0; j < points.length; j++) {
                const p = points[j];
                const dist = haversineKm([p.lat, p.lon], [targetLat, targetLon]) * 1000;
                if (dist < 50) {
                    const pr = p.props || {};
                    if (pr.Rpu) {
                        rpuText = ` Llega al RPU ${pr.Rpu}.`;
                        break;
                    }
                }
            }

            if (type !== 'arrive') {
                text += rpuText;
            }

            allSteps.push({
                text: text.trim(),
                targetLat: targetLat,
                targetLon: targetLon,
                distance: distance,
                street: streetName,
                type: type
            });
        }

        if (allSteps.length === 0) throw new Error("No se generaron pasos");

    } catch (e) {
        console.error("Error obteniendo pasos de OSRM:", e);
        // Fallback simple
        for (const p of points) {
            const pr = p.props || {};
            allSteps.push({
                text: `Dirígete a ${pr.Direccion || 'el siguiente punto'} (RPU ${pr.Rpu || ''})`,
                targetLat: p.lat,
                targetLon: p.lon,
                distance: 0,
                street: '',
                type: 'generic'
            });
        }
        allSteps.push({ text: "Regresa a la Oficina CFE." });
    }

    // --- Inicializar mini mapa ---
    if (navMap) navMap.remove();
    navMap = L.map('mapNav', { zoomControl: false }).setView(start, 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap'
    }).addTo(navMap);

    // Dibujar ruta completa
    const fullRoute = await osrmPolyline([start, ...points.map(p => [p.lat, p.lon]), start]);
    if (routePolyline) navMap.removeLayer(routePolyline);
    routePolyline = L.polyline(fullRoute, { color: '#e74c3c', weight: 6, opacity: 0.85 }).addTo(navMap);

    // Marcador de coche
    if (carMarker) navMap.removeLayer(carMarker);
    carMarker = L.marker(start, {
        icon: L.divIcon({
            className: '',
            html: `<div style="font-size:42px; filter:drop-shadow(0 4px 8px rgba(0,0,0,0.5)); transform:rotate(-15deg);">🚗</div>`,
            iconSize: [48, 48],
            iconAnchor: [24, 24]
        })
    }).addTo(navMap);

    // Iniciar GPS
    if (navigator.geolocation) {
        if (watchId) navigator.geolocation.clearWatch(watchId);
        watchId = navigator.geolocation.watchPosition(onLocationUpdate, onLocationError, {
            enableHighAccuracy: true,
            maximumAge: 3000,
            timeout: 10000
        });
    } else {
        alert("Tu navegador no soporta GPS.");
    }

    // Mostrar primer paso
    updateNavUI();
    setTimeout(speakCurrentStep, 800);
}

// ===== Funciones auxiliares =====

function onLocationUpdate(position) {
    const { latitude, longitude } = position.coords;

    if (carMarker) carMarker.setLatLng([latitude, longitude]);
    if (navMap) navMap.setView([latitude, longitude], 17);

    const current = allSteps[currentStep];
    if (!current || current.targetLat === undefined) return;

    const dist = haversineKm([latitude, longitude], [current.targetLat, current.targetLon]) * 1000;
    document.getElementById('navDistance').textContent = `${dist.toFixed(0)} m`;

    if (dist < 40 && currentStep < allSteps.length - 1) {
        speechSynthesis.cancel();
        const msg = `Llegaste. ${current.text}`;
        const utterance = new SpeechSynthesisUtterance(msg);
        utterance.lang = 'es-MX';
        utterance.rate = 0.9;
        speechSynthesis.speak(utterance);

        currentStep++;
        updateNavUI();
        setTimeout(speakCurrentStep, 2500);
    }
}

function onLocationError(err) {
    console.error("Error de GPS:", err);
    document.getElementById('navInstruction').innerHTML = `<span style="color:red;">Error de GPS: ${err.message}</span>`;
}

function speakCurrentStep() {
    if (!isNavigating) return;
    if (currentStep >= allSteps.length) {
        stopGPSNavigation();
        return;
    }
    const step = allSteps[currentStep];
    const utterance = new SpeechSynthesisUtterance(step.text);
    utterance.lang = 'es-MX';
    utterance.rate = 0.92;
    speechSynthesis.speak(utterance);
}

function updateNavUI() {
    const step = allSteps[currentStep];
    if (step) {
        document.getElementById('navInstruction').innerHTML = `<strong>${step.text}</strong>`;
        document.getElementById('navCurrent').textContent = `Paso ${currentStep + 1} de ${allSteps.length}`;
        document.getElementById('stepCounter').textContent = currentStep + 1;
        document.getElementById('totalSteps').textContent = allSteps.length;
    }
}

// Función global para detener (llamada desde el botón HTML)
window.stopGPSNavigation = function () {
    isNavigating = false;
    if (watchId) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
    }
    speechSynthesis.cancel();
    if (navMap) {
        navMap.remove();
        navMap = null;
    }
    if (carMarker) {
        carMarker = null;
    }
    const navScreen = document.getElementById('navigationScreen');
    if (navScreen) navScreen.style.display = 'none';
    // Opcional: mostrar un mensaje de finalización
    alert("Navegación finalizada. Has regresado a la oficina.");
};

// ===== Botón de inicio =====
if (btnStartGPSNavigation) {
    btnStartGPSNavigation.addEventListener('click', async () => {
        const data = window.lastRouteData;
        if (!data) {
            alert("Primero genera las rutas");
            return;
        }
        startGPSNavigation(data);
    });
}


