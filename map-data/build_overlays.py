"""Build simplified, offline city outlines and nature overlays."""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
provinces = json.loads((ROOT / 'china-provinces.geojson').read_text(encoding='utf-8'))

def thin(points, distance=0.015, closed=False):
    if len(points) < 5:
        return points
    out = [points[0]]
    for point in points[1:-1]:
        if abs(point[0] - out[-1][0]) + abs(point[1] - out[-1][1]) >= distance:
            out.append(point)
    out.append(points[-1])
    if closed and len(out) < 4:
        return points
    return [[round(p[0], 4), round(p[1], 4)] for p in out]

def simplify(geometry):
    if not geometry:
        return None
    t, c = geometry['type'], geometry['coordinates']
    if t == 'Polygon': c = [thin(ring, closed=True) for ring in c]
    elif t == 'MultiPolygon': c = [[thin(ring, closed=True) for ring in poly] for poly in c]
    elif t == 'LineString': c = thin(c, distance=0.025)
    elif t == 'MultiLineString': c = [thin(line, distance=0.025) for line in c]
    return {'type': t, 'coordinates': c}

def read_cities(code):
    with urlopen(f'https://geo.datav.aliyun.com/areas_v3/bound/{code}_full.json', timeout=60) as response:
        data = json.load(response)
    result = []
    for feature in data.get('features', []):
        p = feature.get('properties', {})
        if p.get('center') and feature.get('geometry'):
            name = p['name'].removesuffix('市').removesuffix('地区').removesuffix('自治州').removesuffix('盟')
            result.append({'name': name, 'center': p['center'], 'geometry': simplify(feature['geometry'])})
    return result

municipal = {110000:'北京',120000:'天津',310000:'上海',500000:'重庆',810000:'香港',820000:'澳门'}
outlines = [{'name': municipal[f['properties']['adcode']], 'center': f['properties']['center'], 'geometry': simplify(f['geometry'])} for f in provinces['features'] if f['properties'].get('adcode') in municipal]
codes = [f['properties']['adcode'] for f in provinces['features'] if isinstance(f['properties'].get('adcode'), int) and f['properties']['adcode'] not in (*municipal, 710000)]
with ThreadPoolExecutor(max_workers=4) as pool:
    for group in pool.map(read_cities, codes):
        outlines.extend(group)
taiwan = json.loads((ROOT / 'taiwan-counties.json').read_text(encoding='utf-8'))
taipei = next(f for f in taiwan['features'] if f['properties'].get('county_id') == '63000')
outlines.append({'name':'台北', 'center':[121.509062, 25.044332], 'geometry': simplify(taipei['geometry'])})
(ROOT / 'city-boundaries.js').write_text('window.CITY_BOUNDARIES = ' + json.dumps(outlines, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')

rivers_path = ROOT / 'natural-earth-rivers.geojson'
if not rivers_path.exists():
    with urlopen('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson', timeout=120) as response:
        rivers_path.write_bytes(response.read())
rivers_raw = json.loads(rivers_path.read_text(encoding='utf-8'))
def points(geometry):
    c = geometry['coordinates']
    return c if geometry['type'] == 'LineString' else [p for line in c for p in line]
rivers = []
for f in rivers_raw['features']:
    geometry = f.get('geometry')
    if geometry and geometry['type'] in ('LineString', 'MultiLineString') and any(65 <= p[0] <= 143 and 2 <= p[1] <= 58 for p in points(geometry)):
        rivers.append({'type': 'Feature', 'properties': {'name': f.get('properties', {}).get('name')}, 'geometry': simplify(geometry)})

query = {'where': "WWF_MHTNAM LIKE '%Forest%'", 'geometry':'65,2,143,58', 'geometryType':'esriGeometryEnvelope', 'inSR':'4326', 'outSR':'4326', 'spatialRel':'esriSpatialRelIntersects', 'outFields':'ECO_NAME,WWF_MHTNAM', 'maxAllowableOffset':'0.05', 'geometryPrecision':'3', 'f':'geojson'}
url = 'https://services.arcgis.com/As5CFN3ThbQpy8Ph/ArcGIS/rest/services/TerrestrialEcoRegions/FeatureServer/0/query?' + urlencode(query)
with urlopen(url, timeout=120) as response:
    forests = json.load(response)
if forests.get('type') != 'FeatureCollection':
    raise ValueError(f'Invalid forest response: {forests}')
payload = {'rivers': {'type':'FeatureCollection', 'features': rivers}, 'forests': forests}
(ROOT / 'nature-data.js').write_text('window.NATURE_MAP_DATA = ' + json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
print('City outlines:', len(outlines), 'rivers:', len(rivers), 'forest regions:', len(forests['features']))
