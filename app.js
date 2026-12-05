const STORAGE_KEY = 'travel-atlas-entries-v1';
const state = { entries: loadEntries(), markers: new Map(), pendingPhotos: [], picking: false, draft: null, toastTimer: null, mapMode: 'satellite' };
const $ = (id) => document.getElementById(id);
const dialog = $('entryDialog');
const today = new Date().toISOString().slice(0, 10);
const HD_MIN_ZOOM = 11;

const chinaBounds = L.latLngBounds([18, 73], [54, 135]);
const map = L.map('map', { zoomControl: false, doubleClickZoom: false, worldCopyJump: false, minZoom: 3, maxZoom: 18, zoomSnap: 0.25, zoomDelta: 0.5, maxBounds: [[2, 65], [58, 143]], maxBoundsViscosity: 1 }).fitBounds(chinaBounds, { padding: [12, 12] });
map.getContainer().classList.add('map-satellite');
L.control.zoom({ position: 'bottomright' }).addTo(map);
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
function displayedScaleMeters() {
  const y = map.getSize().y / 2;
  const meters = map.distance(map.containerPointToLatLng([0, y]), map.containerPointToLatLng([100, y]));
  if (!Number.isFinite(meters) || meters <= 0) return Infinity;
  const magnitude = 10 ** (String(Math.floor(meters)).length - 1);
  const unit = meters / magnitude;
  return magnitude * (unit >= 10 ? 10 : unit >= 5 ? 5 : unit >= 3 ? 3 : unit >= 2 ? 2 : 1);
}

const satelliteLayer = L.tileLayer('./tiles/{z}/{x}/{y}.jpg', {
  minZoom: 3,
  maxZoom: 18,
  maxNativeZoom: 8,
  bounds: chinaBounds.pad(0.2),
  noWrap: true,
  tileSize: 256,
  attribution: '本地卫星影像 © Esri、Vantor、Earthstar Geographics、GIS User Community'
}).addTo(map);
satelliteLayer.on('load', () => { if (state.mapMode === 'satellite' && !state.picking && map.getZoom() < HD_MIN_ZOOM) $('mapStatus').textContent = '本地卫星地图已就绪'; });
let satelliteErrorHandled = false;
let fallbackLayer = null;
satelliteLayer.on('tileerror', () => {
  if (state.mapMode !== 'satellite') return;
  $('mapStatus').textContent = '本地卫星瓦片缺失，正在切换标准地图';
  if (satelliteErrorHandled) return;
  satelliteErrorHandled = true;
  fallbackLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  fallbackLayer.on('load', () => { if (state.mapMode === 'satellite') $('mapStatus').textContent = '本地卫星瓦片不可用，已切换标准地图'; });
});

// The local layer remains underneath the online imagery so offline use never goes blank.
const hdLayer = L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
  minZoom: HD_MIN_ZOOM, maxZoom: 18, noWrap: true,
  attribution: '高清影像 © Esri、Vantor、Earthstar Geographics、GIS User Community'
});
let hdLoaded = false;
let hdFailed = false;
function currentMapStatus() {
  if (state.mapMode === 'flat') return '2D 平面地图已就绪';
  if (map.getZoom() < HD_MIN_ZOOM) return '本地卫星地图已就绪';
  if (hdFailed) return hdLoaded ? '部分高清影像不可用，显示本地影像' : '高清影像不可用，显示本地影像';
  return hdLoaded ? '高清卫星影像已加载（在线）' : '正在加载在线高清影像…';
}
hdLayer.on('tileload', () => {
  if (state.mapMode !== 'satellite' || !map.hasLayer(hdLayer)) return;
  hdLoaded = true;
  if (!state.picking) $('mapStatus').textContent = currentMapStatus();
});
hdLayer.on('tileerror', () => {
  if (state.mapMode !== 'satellite' || !map.hasLayer(hdLayer)) return;
  hdFailed = true;
  if (!state.picking) $('mapStatus').textContent = currentMapStatus();
});
function syncHdLayer() {
  const shouldShow = state.mapMode === 'satellite' && map.getZoom() >= HD_MIN_ZOOM;
  if (shouldShow && !map.hasLayer(hdLayer)) {
    hdLoaded = false;
    hdFailed = false;
    hdLayer.addTo(map);
    if (!state.picking) $('mapStatus').textContent = '正在加载在线高清影像…';
  } else if (!shouldShow && map.hasLayer(hdLayer)) {
    map.removeLayer(hdLayer);
  }
  if (!state.picking) $('mapStatus').textContent = currentMapStatus();
}

const provinceColors = ['#e2ebd5', '#d8e6ce', '#e9ead5', '#d3e2d1', '#e3e5d2'];
function boundaryStyle(feature) {
  const dashed = feature.properties?.adcode === '100000_JD';
  const code = Number(feature.properties?.adcode) || 0;
  return state.mapMode === 'satellite'
    ? { color: '#fff5c4', weight: dashed ? 1.4 : 1.2, opacity: map.getZoom() >= HD_MIN_ZOOM ? 0 : 0.9, fillOpacity: 0, dashArray: dashed ? '4 4' : null, interactive: false }
    : { color: '#a4b69c', weight: dashed ? 1.1 : 1, opacity: 1, fillColor: provinceColors[Math.floor(code / 10000) % provinceColors.length], fillOpacity: dashed ? 0 : 1, dashArray: dashed ? '4 4' : null, interactive: false };
}
const boundaryLayer = L.geoJSON(window.CHINA_MAP_DATA.boundaries, { style: boundaryStyle, interactive: false }).addTo(map);
map.createPane('cityHighlights');
map.getPane('cityHighlights').style.zIndex = '420';
map.getPane('cityHighlights').style.pointerEvents = 'none';
function isHdMap() { return state.mapMode === 'satellite' && map.getZoom() >= HD_MIN_ZOOM; }
function syncBoundaryLayers() {
  boundaryLayer.setStyle(boundaryStyle);
  map.getContainer().classList.toggle('map-hd-labels', isHdMap());
  if (isHdMap()) cityHighlightLayer.clearLayers();
}
const forestLayer = L.geoJSON(window.NATURE_MAP_DATA.forests, { interactive: false, style: { stroke: false, fillColor: '#639961', fillOpacity: 0.35 } });
const riverLayer = L.geoJSON(window.NATURE_MAP_DATA.rivers, { interactive: false, style: { color: '#4e9fc0', weight: 1.3, opacity: 0.9 } });
function updateNatureClip() {
  if (state.mapMode !== 'flat') return;
  const firstPath = boundaryLayer.getLayers()[0]?.getElement();
  const svg = firstPath?.ownerSVGElement;
  if (!svg) return;
  const namespace = 'http://www.w3.org/2000/svg';
  let clip = svg.querySelector('#china-nature-clip');
  if (!clip) {
    const defs = document.createElementNS(namespace, 'defs');
    clip = document.createElementNS(namespace, 'clipPath');
    clip.id = 'china-nature-clip';
    clip.setAttribute('clipPathUnits', 'userSpaceOnUse');
    defs.appendChild(clip);
    svg.insertBefore(defs, svg.firstChild);
  }
  clip.replaceChildren();
  boundaryLayer.eachLayer(layer => {
    if (layer.feature?.properties?.adcode === '100000_JD') return;
    const d = layer.getElement()?.getAttribute('d');
    if (!d) return;
    const path = document.createElementNS(namespace, 'path');
    path.setAttribute('d', d);
    path.setAttribute('clip-rule', 'evenodd');
    clip.appendChild(path);
  });
  [forestLayer, riverLayer].forEach(group => group.eachLayer(layer => layer.getElement()?.setAttribute('clip-path', 'url(#china-nature-clip)')));
}
const cityHighlightLayer = L.layerGroup().addTo(map);
const cityLayer = L.layerGroup().addTo(map);
const adminLabelLayer = L.layerGroup().addTo(map);
const naturalLabelLayer = L.layerGroup().addTo(map);
const naturalGrid = new Map();
for (const label of window.NATURAL_NAME_DATA?.labels || []) {
  const key = `${Math.floor(label[1])},${Math.floor(label[0])}`;
  if (!naturalGrid.has(key)) naturalGrid.set(key, []);
  naturalGrid.get(key).push(label);
}
const adminGrid = new Map();
for (const label of window.ADMIN_LABEL_DATA?.labels || []) {
  const name = label[2].trim();
  if (/街道|农场|農場|林场|林場|牧场|牧場|工业|工業|开发区|開發區|园区|園區|管理区|管理區|农村|農村/.test(name)) continue;
  if (label[3] === 4 && !/[镇鎮]$/.test(name)) continue;
  if (label[3] === 3 && !/[县縣区區旗市]$/.test(name)) continue;
  const key = `${Math.floor(label[1])},${Math.floor(label[0])}`;
  if (!adminGrid.has(key)) adminGrid.set(key, []);
  adminGrid.get(key).push(label);
}
function renderAdminLabels() {
  adminLabelLayer.clearLayers();
  if (!isHdMap()) return;
  const bounds = map.getBounds().pad(0.12);
  const showTowns = displayedScaleMeters() <= 2000;
  const occupied = [];
  cityLayer.eachLayer(marker => {
    if (bounds.contains(marker.getLatLng())) {
      const point = map.latLngToContainerPoint(marker.getLatLng());
      const name = marker.getElement()?.querySelector('.city-label')?.textContent || '';
      occupied.push({ x: point.x, y: point.y, width: Math.max(54, [...name].length * 18 + 12) });
    }
  });
  const candidates = [];
  const south = Math.max(2, Math.floor(bounds.getSouth()));
  const north = Math.min(58, Math.floor(bounds.getNorth()));
  const west = Math.max(65, Math.floor(bounds.getWest()));
  const east = Math.min(143, Math.floor(bounds.getEast()));
  for (let lat = south; lat <= north; lat++) {
    for (let lng = west; lng <= east; lng++) {
      for (const label of adminGrid.get(`${lat},${lng}`) || []) {
        if (label[3] === 4 && !showTowns) continue;
        if (bounds.contains([label[1], label[0]])) candidates.push(label);
      }
    }
  }
  candidates.sort((a, b) => a[3] - b[3]);
  for (const [lng, lat, name, level] of candidates) {
    const point = map.latLngToContainerPoint([lat, lng]);
    const width = Math.max(50, [...name].length * (level === 3 ? 18 : 16) + 12);
    if (occupied.some(other => Math.abs(point.x - other.x) < (width + other.width) / 2 + 6 && Math.abs(point.y - other.y) < 26)) continue;
    occupied.push({ x: point.x, y: point.y, width });
    const icon = L.divIcon({ className: 'admin-map-icon', iconSize: [0, 0], html: `<span class="admin-map-label ${level === 3 ? 'county-label' : 'town-label'}">${escapeHtml(name)}</span>` });
    L.marker([lat, lng], { icon, interactive: false, keyboard: false }).addTo(adminLabelLayer);
    if (adminLabelLayer.getLayers().length >= 300) break;
  }
}
function highlightCity(city) {
  cityHighlightLayer.clearLayers();
  if (isHdMap()) return;
  const matches = window.CITY_BOUNDARIES.filter(outline => outline.name === city.name);
  matches.sort((a, b) => (a.center[0] - city.lng) ** 2 + (a.center[1] - city.lat) ** 2 - ((b.center[0] - city.lng) ** 2 + (b.center[1] - city.lat) ** 2));
  if (matches[0]) L.geoJSON({ type: 'Feature', properties: {}, geometry: matches[0].geometry }, {
    pane: 'cityHighlights', interactive: false, style: { color: '#ffdc47', weight: 3, opacity: 1, fillColor: '#ffdf56', fillOpacity: 0.25 }
  }).addTo(cityHighlightLayer);
}
function renderCities() {
  cityLayer.clearLayers();
  cityHighlightLayer.clearLayers();
  const showAll = map.getZoom() >= 7;
  const priority = ['北京', '上海', '广州', '成都', '重庆', '武汉', '西安', '乌鲁木齐', '拉萨', '哈尔滨', '昆明', '兰州', '南宁', '台北', '香港', '海口', '沈阳', '南京', '杭州', '深圳'];
  const candidates = window.CHINA_MAP_DATA.cities.filter(city => showAll || city.major).sort((a, b) => {
    const rank = city => { const index = priority.indexOf(city.name); return index < 0 ? priority.length : index; };
    return rank(a) - rank(b);
  });
  const occupied = [];
  candidates.forEach(city => {
    const point = map.project([city.lat, city.lng]);
    if (occupied.some(other => Math.abs(point.x - other.x) < 55 && Math.abs(point.y - other.y) < 19)) return;
    occupied.push(point);
    const icon = L.divIcon({ className: 'city-icon', html: `<span class="city-label"><i></i>${escapeHtml(city.name)}</span>`, iconSize: [0, 0] });
    const marker = L.marker([city.lat, city.lng], { icon, interactive: true, keyboard: true, title: `${city.name}：点击添加足迹` }).addTo(cityLayer);
    marker.on('mouseover', () => highlightCity(city));
    marker.on('mouseout', () => cityHighlightLayer.clearLayers());
    marker.on('click', event => {
      if (event.originalEvent) L.DomEvent.stopPropagation(event.originalEvent);
      if (!dialog.open) selectLocation({ lat: city.lat, lng: city.lng }, city.name);
    });
    marker.on('dblclick', event => { if (event.originalEvent) L.DomEvent.stopPropagation(event.originalEvent); });
    marker.getElement().setAttribute('aria-label', `${city.name}，添加足迹`);
    marker.getElement().addEventListener('focus', () => highlightCity(city));
    marker.getElement().addEventListener('blur', () => cityHighlightLayer.clearLayers());
  });
}
function isMajorNaturalLabel(label) {
  return label[5] <= 5 || (label[5] <= 12 && label[4] <= 6);
}
function renderNaturalLabels() {
  naturalLabelLayer.clearLayers();
  if (displayedScaleMeters() > 20000) return;
  const bounds = map.getBounds().pad(0.1);
  const occupied = [];
  for (const [layer, selector, fallbackSize] of [[cityLayer, '.city-label', 18], [adminLabelLayer, '.admin-map-label', 16]]) {
    layer.eachLayer(marker => {
      if (!bounds.contains(marker.getLatLng())) return;
      const point = map.latLngToContainerPoint(marker.getLatLng());
      const label = marker.getElement()?.querySelector(selector);
      const width = label?.getBoundingClientRect().width || Math.max(48, [...(label?.textContent || '')].length * fallbackSize);
      occupied.push({ x: point.x, y: point.y, width });
    });
  }
  const candidates = [];
  const south = Math.max(2, Math.floor(bounds.getSouth()));
  const north = Math.min(58, Math.floor(bounds.getNorth()));
  const west = Math.max(65, Math.floor(bounds.getWest()));
  const east = Math.min(143, Math.floor(bounds.getEast()));
  for (let lat = south; lat <= north; lat++) {
    for (let lng = west; lng <= east; lng++) {
      for (const label of naturalGrid.get(`${lat},${lng}`) || []) {
        const major = isMajorNaturalLabel(label);
        if ((!major && !isHdMap()) || map.getZoom() < label[4]) continue;
        if (bounds.contains([label[1], label[0]])) candidates.push(label);
      }
    }
  }
  candidates.sort((a, b) => a[5] - b[5] || a[4] - b[4]);
  let count = 0;
  for (const label of candidates) {
    const [lng, lat, name, kind, , priority] = label;
    const major = isMajorNaturalLabel(label);
    const point = map.latLngToContainerPoint([lat, lng]);
    const width = Math.max(38, [...name].length * (priority <= 12 ? 17 : 15) + 10);
    if (occupied.some(other => Math.abs(point.x - other.x) < (width + other.width) / 2 + 8 && Math.abs(point.y - other.y) < 28)) continue;
    occupied.push({ x: point.x, y: point.y, width });
    const category = ['river', 'lake', 'sea'].includes(kind) ? 'water' : 'land';
    const icon = L.divIcon({ className: 'natural-map-icon', iconSize: [0, 0], html: `<span class="natural-map-label natural-${category} ${major ? 'natural-major' : ''}">${escapeHtml(name)}</span>` });
    L.marker([lat, lng], { icon, interactive: false, keyboard: false }).addTo(naturalLabelLayer);
    if (++count >= 160) break;
  }
}
renderCities();
renderNaturalLabels();
map.on('zoomend', () => { renderCities(); syncHdLayer(); syncBoundaryLayers(); updateNatureClip(); renderAdminLabels(); renderNaturalLabels(); });
map.on('moveend resize', () => { renderAdminLabels(); renderNaturalLabels(); });
map.on('moveend resize viewreset', updateNatureClip);

function setMapMode(mode) {
  if (!['satellite', 'flat'].includes(mode)) return;
  state.mapMode = mode;
  const satellite = mode === 'satellite';
  if (satellite) { satelliteLayer.addTo(map); map.removeLayer(forestLayer); map.removeLayer(riverLayer); }
  else { map.removeLayer(satelliteLayer); if (fallbackLayer) map.removeLayer(fallbackLayer); forestLayer.addTo(map); riverLayer.addTo(map); updateNatureClip(); }
  syncHdLayer();
  map.getContainer().classList.toggle('map-satellite', satellite);
  map.getContainer().classList.toggle('map-flat', !satellite);
  syncBoundaryLayers();
  renderAdminLabels();
  renderNaturalLabels();
  document.querySelectorAll('[data-map-mode]').forEach(button => {
    const active = button.dataset.mapMode === mode;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  $('natureLegend').hidden = satellite;
  const attribution = $('mapAttribution');
  attribution.textContent = satellite ? '卫星影像 © Esri、Vantor、Earthstar Geographics、GIS User Community；行政区：DataV；乡镇：2020 地名定位；自然地名：' : '行政区：DataV；河流：Natural Earth；森林生态区：The Nature Conservancy（概略）；自然地名：';
  const geoNames = document.createElement('a');
  geoNames.href = 'https://www.geonames.org/';
  geoNames.target = '_blank';
  geoNames.rel = 'noopener noreferrer';
  geoNames.textContent = 'GeoNames';
  attribution.append(geoNames, '、Natural Earth');
  if (!state.picking) $('mapStatus').textContent = currentMapStatus();
}
document.querySelectorAll('[data-map-mode]').forEach(button => button.addEventListener('click', () => setMapMode(button.dataset.mapMode)));

const mapCard = $('mapCard');
const fullscreenButton = $('fullscreenButton');
function updateFullscreenView() {
  const active = document.fullscreenElement === mapCard || mapCard.classList.contains('is-expanded');
  fullscreenButton.setAttribute('aria-pressed', String(active));
  fullscreenButton.setAttribute('aria-label', active ? '退出地图全屏预览' : '全屏预览地图');
  fullscreenButton.querySelector('span').textContent = active ? '退出全屏' : '全屏预览';
  document.body.classList.toggle('map-expanded', mapCard.classList.contains('is-expanded'));
  requestAnimationFrame(() => map.invalidateSize({ pan: false }));
}
fullscreenButton.addEventListener('click', async () => {
  if (document.fullscreenElement === mapCard) {
    await document.exitFullscreen();
  } else if (mapCard.classList.contains('is-expanded')) {
    mapCard.classList.remove('is-expanded');
    updateFullscreenView();
  } else {
    try {
      if (!mapCard.requestFullscreen || !document.fullscreenEnabled) throw new Error('Fullscreen unavailable');
      await mapCard.requestFullscreen();
    } catch {
      mapCard.classList.add('is-expanded');
      updateFullscreenView();
    }
  }
});
document.addEventListener('fullscreenchange', updateFullscreenView);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && mapCard.classList.contains('is-expanded') && !dialog.open) {
    mapCard.classList.remove('is-expanded');
    updateFullscreenView();
  }
});

function selectLocation(coords, cityName = '') {
  if (!state.picking) return openDialog({ ...coords, name: cityName });
  state.draft = { ...(state.draft || {}), lat: Number(coords.lat).toFixed(6), lng: Number(coords.lng).toFixed(6) };
  if (cityName && !state.draft.name) state.draft.name = cityName;
  state.picking = false;
  $('cancelPick').hidden = true;
  $('pickOnMap').textContent = '在地图上选点';
  $('mapStatus').textContent = '已选择地图位置';
  openDialog(state.draft);
}
map.on('dblclick', event => selectLocation(event.latlng));

function loadEntries() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
// IndexedDB accommodates original photos; the legacy localStorage copy is retained.
const DATABASE_NAME = 'travel-atlas-data';
const DATABASE_FLAG = 'travel-atlas-indexeddb-v1';
let database = null;
let storageReady = false;
let photoReadVersion = 0;
let photoReadPending = false;
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('data');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('本地数据库被其他页面占用'));
  });
}
function databaseRead() {
  return new Promise((resolve, reject) => {
    const tx = database.transaction('data', 'readonly');
    const request = tx.objectStore('data').get('entries');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.onabort = () => reject(tx.error || new Error('读取失败'));
  });
}
function databaseWrite(entries) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction('data', 'readwrite');
    tx.objectStore('data').put(entries, 'entries');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('保存失败'));
    tx.onabort = () => reject(tx.error || new Error('保存失败'));
  });
}
async function saveEntries(entries) {
  if (!storageReady) throw new Error('本地数据还未就绪，请稍后重试');
  if (database) {
    await databaseWrite(entries);
    try { localStorage.setItem(DATABASE_FLAG, '1'); } catch { /* IndexedDB has already saved successfully. */ }
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  }
  state.entries = entries;
  render();
}
function saveErrorMessage(error) {
  return error?.name === 'QuotaExceededError' ? '浏览器本地存储空间不足，请清理空间或减少照片后重试。' : '保存失败，请检查浏览器是否允许本地存储后重试。';
}
function showSaveError(message) { $('saveError').textContent = message; $('saveError').hidden = !message; }
function createEntryId() {
  return globalThis.crypto?.randomUUID?.() || `entry-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
function formatDate(value) { if (!value) return '未设置日期'; const [y, m, d] = value.split('-'); return `${y}.${m}.${d}`; }
function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c])); }

function render() {
  $('heroCount').textContent = state.entries.length;
  $('archiveCount').textContent = `${state.entries.length} 个地点`;
  $('emptyState').style.display = state.entries.length ? 'none' : 'block';
  $('archiveGrid').innerHTML = '';
  state.markers.forEach(marker => marker.remove());
  state.markers.clear();
  state.entries.forEach(entry => {
    const template = $('cardTemplate').content.cloneNode(true);
    const card = template.querySelector('.archive-card');
    const img = template.querySelector('img');
    const firstPhoto = entry.photos?.[0];
    img.src = firstPhoto?.data || placeholderImage(entry.name);
    img.alt = `${entry.name} 的照片`;
    img.addEventListener('error', () => { img.src = placeholderImage(entry.name); }, { once: true });
    template.querySelector('.photo-count').textContent = `${entry.photos?.length || 0} 张照片`;
    template.querySelector('.card-date').textContent = formatDate(entry.date);
    template.querySelector('.card-name').textContent = entry.name;
    template.querySelector('.card-coords').textContent = `${Number(entry.lat).toFixed(4)}, ${Number(entry.lng).toFixed(4)}`;
    template.querySelector('.delete-button').addEventListener('click', async () => {
      if (confirm(`删除“${entry.name}”？`)) {
        try { await saveEntries(state.entries.filter(item => item.id !== entry.id)); toast('足迹已删除'); }
        catch (error) { toast(saveErrorMessage(error)); }
      }
    });
    card.addEventListener('click', (event) => {
      if (!event.target.closest('.delete-button')) {
        map.setView([entry.lat, entry.lng], 9);
        state.markers.get(entry.id)?.openPopup();
      }
    });
    $('archiveGrid').appendChild(template);
    const marker = L.marker([entry.lat, entry.lng]).addTo(map);
    marker.bindPopup(createEntryPreview(entry), { className: 'entry-preview-popup', autoPan: false, maxWidth: 260 });
    attachPreviewInteraction(marker, entry);
    state.markers.set(entry.id, marker);
  });
  renderTimeline();
}

function timelineDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}
function renderTimeline() {
  const list = $('timelineList');
  list.replaceChildren();
  $('timelineEmpty').hidden = state.entries.length > 0;
  const entries = state.entries.map((entry, index) => ({ entry, index, date: timelineDate(entry.date) }));
  entries.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.index - b.index);
  let groupKey = null;
  let groupList;
  entries.forEach(({ entry, date }) => {
    const year = date ? date.slice(0, 4) : '未设置日期';
    if (year !== groupKey) {
      groupKey = year;
      const group = document.createElement('section'); group.className = 'timeline-year';
      const title = document.createElement('h3'); title.className = 'timeline-year-title'; if (!date) title.classList.add('is-undated'); title.textContent = year;
      groupList = document.createElement('ol'); groupList.className = 'timeline-items';
      group.append(title, groupList); list.appendChild(group);
    }
    const item = document.createElement('li'); item.className = 'timeline-item'; item.dataset.entryId = entry.id;
    const dateLabel = document.createElement('span'); dateLabel.className = 'timeline-date';
    dateLabel.textContent = date ? `${date.slice(5, 7)} / ${date.slice(8, 10)}` : '日期待补充';
    const card = document.createElement('div'); card.className = 'timeline-card';
    const photos = entryPhotos(entry);
    if (photos.length) {
      const cover = document.createElement('button'); cover.type = 'button'; cover.className = 'timeline-cover';
      cover.setAttribute('aria-label', `打开${entry.name}的照片集`);
      const image = document.createElement('img'); setPhoto(image, photos[0], entry.name, 0);
      cover.appendChild(image); cover.addEventListener('click', () => openAlbum(entry)); card.appendChild(cover);
    } else {
      const cover = document.createElement('div'); cover.className = 'timeline-cover timeline-cover-empty'; cover.setAttribute('aria-hidden', 'true'); cover.textContent = '⌖'; card.appendChild(cover);
    }
    const content = document.createElement('div'); content.className = 'timeline-card-content';
    const detail = document.createElement('span'); detail.className = 'timeline-card-meta'; detail.textContent = photos.length ? `${photos.length} 张照片` : '暂无照片';
    const name = document.createElement('h4'); name.textContent = entry.name;
    const actions = document.createElement('div'); actions.className = 'timeline-actions';
    if (photos.length) {
      const album = document.createElement('button'); album.type = 'button'; album.textContent = '查看照片集 ↗';
      album.addEventListener('click', () => openAlbum(entry)); actions.appendChild(album);
    }
    const locate = document.createElement('button'); locate.type = 'button'; locate.textContent = '在地图中查看 ↗';
    locate.addEventListener('click', () => {
      $('mapCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
      map.setView([entry.lat, entry.lng], 9);
      state.markers.get(entry.id)?.openPopup();
    });
    actions.appendChild(locate); content.append(detail, name, actions); card.appendChild(content);
    item.append(dateLabel, card); groupList.appendChild(item);
  });
}

// Imported entries can contain missing photo fields; only usable photos appear in the album.
function entryPhotos(entry) {
  return Array.isArray(entry.photos) ? entry.photos.filter(photo => photo && typeof photo.data === 'string' && photo.data) : [];
}
function setPhoto(image, photo, name, index) {
  image.alt = `${name} · 第 ${index + 1} 张照片`;
  image.onerror = () => { image.onerror = null; image.src = placeholderImage(name); };
  image.src = photo.data;
}
function createEntryPreview(entry) {
  const photos = entryPhotos(entry);
  const container = document.createElement('div');
  container.className = 'entry-preview';
  const media = document.createElement('button');
  media.type = 'button';
  media.className = 'entry-preview-media';
  media.disabled = !photos.length;
  media.setAttribute('aria-label', photos.length ? `查看${entry.name}的 ${photos.length} 张照片` : `${entry.name}暂无照片`);
  const image = document.createElement('img');
  if (photos.length) setPhoto(image, photos[0], entry.name, 0);
  else { image.src = placeholderImage(entry.name); image.alt = ''; }
  media.appendChild(image);
  if (photos.length) {
    const hint = document.createElement('span');
    hint.className = 'entry-preview-hint';
    hint.textContent = '查看相册 ↗';
    media.appendChild(hint);
    media.addEventListener('click', () => openAlbum(entry));
  }
  const details = document.createElement('div');
  details.className = 'entry-preview-details';
  const title = document.createElement('strong'); title.textContent = entry.name;
  const meta = document.createElement('span'); meta.textContent = `${formatDate(entry.date)} · ${photos.length ? `${photos.length} 张照片` : '暂无照片'}`;
  details.append(title, meta);
  container.append(media, details);
  return container;
}
function attachPreviewInteraction(marker, entry) {
  let closeTimer;
  const cancelClose = () => clearTimeout(closeTimer);
  const scheduleClose = () => {
    cancelClose();
    closeTimer = setTimeout(() => {
      const popup = marker.getPopup()?.getElement();
      const active = document.activeElement;
      if (popup?.contains(active) || marker.getElement()?.contains(active)) return;
      marker.closePopup();
    }, 350);
  };
  const hoverAvailable = window.matchMedia('(hover: hover)').matches;
  if (hoverAvailable) {
    marker.on('mouseover', () => { cancelClose(); marker.openPopup(); });
    marker.on('mouseout', scheduleClose);
    const element = marker.getElement();
    element.addEventListener('focus', () => { cancelClose(); marker.openPopup(); });
    element.addEventListener('blur', scheduleClose);
  }
  marker.getElement().setAttribute('aria-label', `${entry.name}，${entryPhotos(entry).length} 张照片，打开预览`);
  marker.on('popupopen', event => {
    const element = event.popup.getElement();
    if (element.dataset.previewEvents) return;
    element.dataset.previewEvents = 'true';
    element.addEventListener('mouseenter', cancelClose);
    element.addEventListener('mouseleave', scheduleClose);
    element.addEventListener('focusin', cancelClose);
    element.addEventListener('focusout', scheduleClose);
  });
  marker.on('remove', cancelClose);
}
const albumDialog = $('albumDialog');
let albumEntry = null;
let albumPhotos = [];
let albumIndex = 0;
function showAlbumPhoto(index) {
  if (!albumPhotos.length) return;
  albumIndex = (index + albumPhotos.length) % albumPhotos.length;
  setPhoto($('albumImage'), albumPhotos[albumIndex], albumEntry.name, albumIndex);
  $('albumCounter').textContent = `${albumIndex + 1} / ${albumPhotos.length}`;
  $('albumPrevious').hidden = $('albumNext').hidden = albumPhotos.length < 2;
  [...$('albumThumbnails').children].forEach((button, i) => {
    button.classList.toggle('is-active', i === albumIndex);
    button.setAttribute('aria-pressed', String(i === albumIndex));
  });
}
function showAlbumGallery() {
  $('albumViewer').hidden = true;
  $('albumGallery').hidden = false;
  $('albumIntro').hidden = false;
  $('albumGallery').querySelectorAll('button')[albumIndex]?.focus();
}
function openAlbumViewer(index) {
  showAlbumPhoto(index);
  $('albumGallery').hidden = true;
  $('albumIntro').hidden = true;
  $('albumViewer').hidden = false;
  albumDialog.scrollTop = 0;
  $('albumBack').focus();
}
function openAlbum(entry) {
  const photos = entryPhotos(entry);
  if (!photos.length) return;
  albumEntry = entry; albumPhotos = photos;
  $('albumTitle').textContent = entry.name;
  $('albumMeta').textContent = `${formatDate(entry.date)} · ${photos.length} 张照片`;
  $('albumThumbnails').replaceChildren();
  $('albumGallery').replaceChildren();
  $('albumGallery').dataset.count = String(Math.min(photos.length, 3));
  $('albumViewer').hidden = true;
  $('albumGallery').hidden = false;
  $('albumIntro').hidden = false;
  albumIndex = 0;
  photos.forEach((photo, index) => {
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'album-thumbnail'; button.setAttribute('aria-label', `查看第 ${index + 1} 张照片`);
    const image = document.createElement('img'); setPhoto(image, photo, entry.name, index);
    button.appendChild(image); button.addEventListener('click', () => showAlbumPhoto(index));
    $('albumThumbnails').appendChild(button);
    const tile = document.createElement('button'); tile.type = 'button';
    tile.className = 'album-tile'; tile.setAttribute('aria-label', `放大查看第 ${index + 1} 张照片`);
    const tileImage = document.createElement('img'); setPhoto(tileImage, photo, entry.name, index);
    tile.appendChild(tileImage); tile.addEventListener('click', () => openAlbumViewer(index));
    $('albumGallery').appendChild(tile);
  });
  showAlbumPhoto(0);
  if (!albumDialog.open) albumDialog.showModal();
}
$('closeAlbum').addEventListener('click', () => albumDialog.close());
$('albumBack').addEventListener('click', showAlbumGallery);
albumDialog.addEventListener('cancel', event => {
  if (!$('albumViewer').hidden) { event.preventDefault(); showAlbumGallery(); }
});
$('albumPrevious').addEventListener('click', () => showAlbumPhoto(albumIndex - 1));
$('albumNext').addEventListener('click', () => showAlbumPhoto(albumIndex + 1));
albumDialog.addEventListener('keydown', event => {
  if ($('albumViewer').hidden) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); showAlbumPhoto(albumIndex - 1); }
  if (event.key === 'ArrowRight') { event.preventDefault(); showAlbumPhoto(albumIndex + 1); }
});

function placeholderImage(name) {
  const text = escapeHtml((name || '足迹').slice(0, 8));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600"><rect width="900" height="600" fill="#e6ebdf"/><circle cx="450" cy="260" r="92" fill="#d1dd93"/><path d="M450 168c-48 0-87 39-87 87 0 64 87 169 87 169s87-105 87-169c0-48-39-87-87-87Z" fill="#7f8e24"/><circle cx="450" cy="255" r="27" fill="#e6ebdf"/><text x="450" y="490" text-anchor="middle" font-family="Arial,sans-serif" font-size="32" fill="#68732b">${text}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function openDialog(coords = {}) {
  const draft = state.draft;
  photoReadVersion++; photoReadPending = false;
  $('saveEntry').disabled = !storageReady;
  showSaveError('');
  $('entryForm').reset();
  $('entryDate').value = draft?.date || today;
  $('entryName').value = draft?.name || coords.name || '';
  $('entryLat').value = coords.lat ?? draft?.lat ?? '';
  $('entryLng').value = coords.lng ?? draft?.lng ?? '';
  state.pendingPhotos = draft?.photos || [];
  $('photoPreview').innerHTML = state.pendingPhotos.length ? state.pendingPhotos.map(photo => `<img src="${photo.data}" alt="${escapeHtml(photo.name)}" />`).join('') : '<span>可选择多张照片，照片会随导出数据包一起保存</span>';
  dialog.showModal();
  setTimeout(() => $('entryName').focus(), 50);
}

$('addButton').addEventListener('click', () => openDialog());
$('emptyAddButton').addEventListener('click', () => openDialog());
$('closeEntry').addEventListener('click', () => dialog.close());
$('cancelEntry').addEventListener('click', () => dialog.close());
$('entryPhotos').addEventListener('change', async (event) => {
  const version = ++photoReadVersion;
  photoReadPending = true; $('saveEntry').disabled = true; showSaveError('');
  try {
    const photos = await Promise.all([...event.target.files].map(fileToDataUrl));
    if (version !== photoReadVersion) return;
    state.pendingPhotos = photos;
    $('photoPreview').innerHTML = photos.length ? photos.map(photo => `<img src="${photo.data}" alt="${escapeHtml(photo.name)}" />`).join('') : '<span>可选择多张照片，照片会随导出数据包一起保存</span>';
  } catch {
    if (version === photoReadVersion) { state.pendingPhotos = []; showSaveError('照片读取失败，请重新选择照片。'); }
  } finally {
    if (version === photoReadVersion) { photoReadPending = false; $('saveEntry').disabled = !storageReady; }
  }
});
$('pickOnMap').addEventListener('click', () => {
  state.draft = { name: $('entryName').value.trim(), date: $('entryDate').value, photos: state.pendingPhotos };
  state.picking = true;
  $('cancelPick').hidden = false;
  $('pickOnMap').textContent = '请双击地图';
  dialog.close();
  $('mapStatus').textContent = '请双击地图选择位置，或点击城市名称';
});
$('cancelPick').addEventListener('click', () => {
  state.picking = false;
  $('cancelPick').hidden = true;
  $('pickOnMap').textContent = '在地图上选点';
  openDialog(state.draft || {});
});
$('entryForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (photoReadPending || !storageReady || $('saveEntry').disabled) return;
  const name = $('entryName').value.trim();
  const date = $('entryDate').value;
  const lat = Number($('entryLat').value);
  const lng = Number($('entryLng').value);
  if (!name || !date || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return showSaveError('请填写有效的地点、日期和坐标。');
  const entry = { id: createEntryId(), name, date, lat, lng, photos: state.pendingPhotos };
  $('saveEntry').disabled = true; showSaveError('');
  try {
    await saveEntries([entry, ...state.entries]);
    state.draft = null;
    dialog.close();
    map.setView([entry.lat, entry.lng], 8);
    state.markers.get(entry.id)?.openPopup();
    toast('已保存到当前浏览器');
  } catch (error) { showSaveError(saveErrorMessage(error)); }
  finally { $('saveEntry').disabled = false; }
});
dialog.addEventListener('close', () => { if (state.picking) return; state.draft = null; $('mapStatus').textContent = currentMapStatus(); });

function fileToDataUrl(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve({ name: file.name, type: file.type, data: reader.result }); reader.onerror = reject; reader.readAsDataURL(file); }); }

async function searchPlaces() {
  const query = $('placeSearch').value.trim();
  if (!query) return toast('请输入城市或地点');
  $('mapStatus').textContent = '正在搜索地点…';
  $('searchResults').innerHTML = '';
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=zh-CN&countrycodes=cn&limit=5&q=${encodeURIComponent(query)}`);
    if (!response.ok) throw new Error('search failed');
    const results = await response.json();
    $('searchResults').innerHTML = results.length ? results.map((item, index) => `<button class="search-result" data-index="${index}" type="button">${escapeHtml(item.display_name.split(',').slice(0, 2).join('，'))}<small>${escapeHtml(item.display_name)}</small></button>`).join('') : '<div class="search-result">没有找到结果</div>';
    results.forEach((item, index) => $('searchResults').querySelector(`[data-index="${index}"]`)?.addEventListener('click', () => { map.setView([Number(item.lat), Number(item.lon)], 11); $('searchResults').innerHTML = ''; $('placeSearch').value = item.display_name.split(',')[0]; $('mapStatus').textContent = '已定位搜索结果'; }));
  } catch { $('searchResults').innerHTML = '<div class="search-result">搜索暂时不可用，请直接点击地图选点</div>'; $('mapStatus').textContent = '搜索服务暂时不可用'; }
}
$('searchButton').addEventListener('click', searchPlaces);
$('placeSearch').addEventListener('keydown', event => { if (event.key === 'Enter') searchPlaces(); });

function download(name, content, type) { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([content], { type })); link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 500); }
$('exportButton').addEventListener('click', async () => {
  if (!storageReady) return toast('本地数据尚未就绪，请稍后再试');
  const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), entries: state.entries }, null, 2);
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: '足迹地图备份.json', types: [{ description: '足迹地图备份', accept: { 'application/json': ['.json'] } }] });
      const writable = await handle.createWritable();
      await writable.write(payload);
      await writable.close();
      toast('备份已保存到所选位置');
    } catch (error) {
      if (error.name !== 'AbortError') toast('备份保存失败，请重试');
    }
  } else {
    download('足迹地图备份.json', payload, 'application/json');
    toast('备份已开始下载，请在浏览器下载记录中查看');
  }
});
$('importButton').addEventListener('click', () => $('importInput').click());
$('importInput').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.entries)) throw new Error('invalid');
    const valid = parsed.entries.filter(entry => entry && typeof entry.name === 'string' && entry.name.trim() && Number.isFinite(Number(entry.lat)) && Number.isFinite(Number(entry.lng)));
    if (valid.length !== parsed.entries.length) throw new Error('invalid');
    if (state.entries.length && !window.confirm(`打开备份将替换当前浏览器中的 ${state.entries.length} 条足迹，是否继续？建议先保存当前备份。`)) { event.target.value = ''; return; }
    const entries = valid.map(entry => ({ ...entry, id: entry.id || createEntryId(), lat: Number(entry.lat), lng: Number(entry.lng), photos: Array.isArray(entry.photos) ? entry.photos : [] }));
    await saveEntries(entries);
    toast(`已导入 ${state.entries.length} 条足迹`);
  } catch (error) { toast(error?.message === 'invalid' ? '导入失败：请选择足迹地图导出的 JSON 文件' : saveErrorMessage(error)); }
  event.target.value = '';
});

function toast(message) { const node = $('toast'); node.textContent = message; node.classList.add('is-visible'); clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => node.classList.remove('is-visible'), 2600); }

async function bootstrap() {
  $('saveEntry').disabled = true;
  try {
    database = await openDatabase();
    const saved = await databaseRead();
    if (Array.isArray(saved)) state.entries = saved;
    else if (!localStorage.getItem(STORAGE_KEY)) {
      try { const response = await fetch('./data.json', { cache: 'no-store' }); if (response.ok) { const remote = await response.json(); if (Array.isArray(remote.entries)) state.entries = remote.entries; } } catch { /* local-first fallback */ }
    }
    storageReady = true;
  } catch (error) {
    database = null;
    if (localStorage.getItem(DATABASE_FLAG)) {
      toast('本地照片数据库暂时无法读取，请关闭其他页面后重试');
    } else {
      storageReady = true;
    }
  }
  $('saveEntry').disabled = !storageReady;
  render();
}
bootstrap();
