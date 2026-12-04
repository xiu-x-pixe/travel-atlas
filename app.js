const STORAGE_KEY = 'travel-atlas-entries-v1';
const state = { entries: loadEntries(), markers: new Map(), pendingPhotos: [], picking: false };
const $ = (id) => document.getElementById(id);
const dialog = $('entryDialog');
const today = new Date().toISOString().slice(0, 10);
$('entryDate').value = today;

const map = L.map('map', { zoomControl: false }).setView([35.86, 104.19], 4.4);
L.control.zoom({ position: 'bottomright' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);

map.on('click', (event) => {
  if (!dialog.open) openDialog({ lat: event.latlng.lat, lng: event.latlng.lng });
  else { $('entryLat').value = event.latlng.lat.toFixed(6); $('entryLng').value = event.latlng.lng.toFixed(6); state.picking = false; $('pickOnMap').textContent = '在地图上选点'; map.closePopup(); }
});

function loadEntries() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } }
function saveEntries() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.entries)); render(); }
function formatDate(value) { if (!value) return '未设置日期'; const [y,m,d] = value.split('-'); return `${y}.${m}.${d}`; }
function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }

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
    template.querySelector('.photo-count').textContent = `${entry.photos?.length || 0} 张照片`;
    template.querySelector('.card-date').textContent = formatDate(entry.date);
    template.querySelector('.card-name').textContent = entry.name;
    template.querySelector('.card-coords').textContent = `${Number(entry.lat).toFixed(4)}, ${Number(entry.lng).toFixed(4)}`;
    template.querySelector('.delete-button').addEventListener('click', () => { if (confirm(`删除“${entry.name}”？`)) { state.entries = state.entries.filter(item => item.id !== entry.id); saveEntries(); } });
    card.addEventListener('click', (event) => { if (!event.target.closest('.delete-button')) { map.setView([entry.lat, entry.lng], 9); state.markers.get(entry.id)?.openPopup(); } });
    $('archiveGrid').appendChild(template);
    const marker = L.marker([entry.lat, entry.lng]).addTo(map).bindPopup(`<div class="popup-title">${escapeHtml(entry.name)}</div><div class="popup-date">${formatDate(entry.date)} · ${entry.photos?.length || 0} 张照片</div>`);
    state.markers.set(entry.id, marker);
  });
}
function placeholderImage(name) { const text = encodeURIComponent((name || '足迹').slice(0, 8)); return `https://placehold.co/900x600/e6ebdf/68732b?text=${text}`; }

function openDialog(coords = {}) {
  $('entryForm').reset(); $('entryDate').value = today; $('entryLat').value = coords.lat?.toFixed(6) || ''; $('entryLng').value = coords.lng?.toFixed(6) || ''; $('photoPreview').innerHTML = '<span>可选择多张照片，照片会随导出数据包一起保存</span>'; state.pendingPhotos = []; dialog.showModal(); setTimeout(() => $('entryName').focus(), 50);
}
$('addButton').addEventListener('click', () => openDialog());
$('emptyAddButton').addEventListener('click', () => openDialog());
$('entryPhotos').addEventListener('change', async (event) => { state.pendingPhotos = await Promise.all([...event.target.files].map(fileToDataUrl)); $('photoPreview').innerHTML = state.pendingPhotos.length ? state.pendingPhotos.map(photo => `<img src="${photo.data}" alt="${escapeHtml(photo.name)}" />`).join('') : '<span>可选择多张照片，照片会随导出数据包一起保存</span>'; });
$('pickOnMap').addEventListener('click', () => { state.picking = true; $('pickOnMap').textContent = '请点击地图'; dialog.close(); $('mapStatus').textContent = '请点击地图选择位置'; });
$('entryForm').addEventListener('submit', (event) => { event.preventDefault(); const entry = { id: crypto.randomUUID(), name: $('entryName').value.trim(), date: $('entryDate').value, lat: Number($('entryLat').value), lng: Number($('entryLng').value), photos: state.pendingPhotos }; if (!entry.name || !Number.isFinite(entry.lat) || !Number.isFinite(entry.lng)) return; state.entries.unshift(entry); saveEntries(); dialog.close(); map.setView([entry.lat, entry.lng], 8); state.markers.get(entry.id)?.openPopup(); });
dialog.addEventListener('close', () => { if (state.picking) return; $('mapStatus').textContent = '地图已就绪'; });

function fileToDataUrl(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve({ name: file.name, type: file.type, data: reader.result }); reader.onerror = reject; reader.readAsDataURL(file); }); }

async function searchPlaces() {
  const query = $('placeSearch').value.trim(); if (!query) return;
  $('mapStatus').textContent = '正在搜索地点…'; $('searchResults').innerHTML = '';
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=zh-CN&countrycodes=cn&limit=5&q=${encodeURIComponent(query)}`);
    if (!response.ok) throw new Error('search failed'); const results = await response.json();
    $('searchResults').innerHTML = results.length ? results.map((item, index) => `<button class="search-result" data-index="${index}" type="button">${escapeHtml(item.display_name.split(',').slice(0,2).join('，'))}<small>${escapeHtml(item.display_name)}</small></button>`).join('') : '<div class="search-result">没有找到结果</div>';
    results.forEach((item, index) => $('searchResults').querySelector(`[data-index="${index}"]`)?.addEventListener('click', () => { map.setView([Number(item.lat), Number(item.lon)], 11); $('searchResults').innerHTML = ''; $('placeSearch').value = item.display_name.split(',')[0]; $('mapStatus').textContent = '已定位搜索结果'; }));
  } catch { $('searchResults').innerHTML = '<div class="search-result">搜索暂时不可用，请直接点击地图选点</div>'; $('mapStatus').textContent = '搜索服务暂时不可用'; }
}
$('searchButton').addEventListener('click', searchPlaces); $('placeSearch').addEventListener('keydown', event => { if (event.key === 'Enter') searchPlaces(); });

function download(name, content, type) { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([content], { type })); link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 500); }
$('exportButton').addEventListener('click', () => { const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), entries: state.entries }, null, 2); download('data.json', payload, 'application/json'); });
$('importButton').addEventListener('click', () => $('importInput').click());
$('importInput').addEventListener('change', async event => { const file = event.target.files?.[0]; if (!file) return; try { const parsed = JSON.parse(await file.text()); if (!Array.isArray(parsed.entries)) throw new Error('invalid'); state.entries = parsed.entries; saveEntries(); } catch { alert('导入失败：请选择足迹地图导出的 JSON 文件。'); } event.target.value = ''; });
async function bootstrap() {
  if (!localStorage.getItem(STORAGE_KEY)) {
    try { const response = await fetch('./data.json', { cache: 'no-store' }); if (response.ok) { const remote = await response.json(); if (Array.isArray(remote.entries)) state.entries = remote.entries; } } catch { /* local-first fallback */ }
  }
  render();
}
bootstrap();
