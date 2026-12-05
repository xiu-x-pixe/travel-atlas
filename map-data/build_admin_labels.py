"""Build offline county/town labels, rejecting geocodes outside their county.

Source geocodes are approximate administrative/place locations from 2020, not
surveyed geometric centroids. DataV county geometries are used only to validate
and position the labels; no county borders are rendered in the application.
"""
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
SOURCE_URL = 'https://raw.githubusercontent.com/Sanotsu/regional-coordinates-of-China/master/pcas-data/pcas-code-with-coordinates.json'
SOURCE = ROOT / 'admin-points-source.json'
CACHE = ROOT / '.admin_cache'
CACHE.mkdir(exist_ok=True)
if not SOURCE.exists():
    with urlopen(SOURCE_URL, timeout=120) as response:
        SOURCE.write_bytes(response.read())
records = json.loads(SOURCE.read_text(encoding='utf-8'))
county_codes = {str(x['code'])[:6] for x in records if x.get('level') == 3 and len(str(x.get('code', ''))) >= 6}

def endpoint(code):
    if code[:2] in ('11', '12', '31', '50'):
        return code[:2] + '0000'
    return code[:4] + '00'

def fetch(code, full=True):
    suffix = '_full' if full else ''
    dest = CACHE / f'{code}{suffix}.json'
    if dest.exists():
        return json.loads(dest.read_text(encoding='utf-8'))
    url = f'https://geo.datav.aliyun.com/areas_v3/bound/{code}{suffix}.json'
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={'User-Agent': 'TravelAtlas/1.0'}), timeout=45) as response:
                data = json.load(response)
            if data.get('type') == 'FeatureCollection':
                dest.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
                return data
        except HTTPError as error:
            if error.code == 404:
                return None
            if attempt == 2:
                print(f'FAILED {code}{suffix}: {error}', flush=True)
        except Exception as error:
            if attempt == 2:
                print(f'FAILED {code}{suffix}: {error}', flush=True)
        time.sleep(.4 * (attempt + 1))
    return None

def fetch_many(jobs):
    results = []
    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = {pool.submit(fetch, code, full): (code, full) for code, full in jobs}
        for index, future in enumerate(as_completed(futures), 1):
            data = future.result()
            if data:
                results.extend(data.get('features', []))
            if index % 50 == 0 or index == len(jobs):
                print(f'county sources {index}/{len(jobs)}', flush=True)
    return results

endpoints = sorted({endpoint(code) for code in county_codes} | {'810000', '820000'})
features = fetch_many([(code, True) for code in endpoints])
counties = {str(f.get('properties', {}).get('adcode')): f for f in features if f.get('geometry')}
missing = sorted(county_codes - counties.keys())
print('missing county polygons after city downloads:', len(missing), flush=True)
for f in fetch_many([(code, False) for code in missing]):
    code = str(f.get('properties', {}).get('adcode'))
    if f.get('geometry'):
        counties[code] = f

def polygons(geometry):
    if geometry['type'] == 'Polygon': return [geometry['coordinates']]
    if geometry['type'] == 'MultiPolygon': return geometry['coordinates']
    return []

def prepare(geometry):
    result = []
    for poly in polygons(geometry):
        if not poly or not poly[0]: continue
        ring = poly[0]
        xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
        result.append(((min(xs), min(ys), max(xs), max(ys)), poly))
    return result

def in_ring(x, y, ring):
    inside = False
    previous = ring[-1]
    for current in ring:
        x1, y1 = previous[:2]; x2, y2 = current[:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
        previous = current
    return inside

def contains(prepared, x, y):
    for (x0, y0, x1, y1), poly in prepared:
        if x0 <= x <= x1 and y0 <= y <= y1 and in_ring(x, y, poly[0]) and not any(in_ring(x, y, hole) for hole in poly[1:]):
            return True
    return False

def bd_to_gcj(lng, lat):
    x, y = lng - .0065, lat - .006
    z = math.sqrt(x*x+y*y)-.00002*math.sin(y*math.pi*3000/180)
    theta = math.atan2(y, x)-.000003*math.cos(x*math.pi*3000/180)
    return z*math.cos(theta), z*math.sin(theta)

def gcj_to_wgs(lng, lat):
    if not (72.004 <= lng <= 137.8347 and .8293 <= lat <= 55.8271): return lng, lat
    x, y = lng-105, lat-35
    a, ee = 6378245.0, .006693421622965943
    dlat = -100+2*x+3*y+.2*y*y+.1*x*y+.2*math.sqrt(abs(x))
    dlat += (20*math.sin(6*x*math.pi)+20*math.sin(2*x*math.pi))*2/3
    dlat += (20*math.sin(y*math.pi)+40*math.sin(y/3*math.pi))*2/3
    dlat += (160*math.sin(y/12*math.pi)+320*math.sin(y*math.pi/30))*2/3
    dlng = 300+x+2*y+.1*x*x+.1*x*y+.1*math.sqrt(abs(x))
    dlng += (20*math.sin(6*x*math.pi)+20*math.sin(2*x*math.pi))*2/3
    dlng += (20*math.sin(x*math.pi)+40*math.sin(x/3*math.pi))*2/3
    dlng += (150*math.sin(x/12*math.pi)+300*math.sin(x/30*math.pi))*2/3
    rad = lat/180*math.pi; magic = 1-ee*math.sin(rad)**2; root = math.sqrt(magic)
    dlat = dlat*180/((a*(1-ee)/(magic*root))*math.pi)
    dlng = dlng*180/(a/root*math.cos(rad)*math.pi)
    return lng-dlng, lat-dlat

prepared = {code: prepare(f['geometry']) for code, f in counties.items()}
labels = []
for code, f in counties.items():
    p = f.get('properties', {}); point = p.get('centroid') or p.get('center')
    if not point or not p.get('name'): continue
    lng, lat = point[:2]
    if not contains(prepared[code], lng, lat):
        point = p.get('center') or point; lng, lat = point[:2]
    if code[:2] not in ('81', '82'): lng, lat = gcj_to_wgs(lng, lat)
    labels.append([round(lng, 5), round(lat, 5), p['name'], 3])

accepted = rejected = missing_parent = 0
for x in records:
    if x.get('level') != 4: continue
    parent = str(x.get('code', ''))[:6]
    if parent not in prepared: missing_parent += 1; continue
    lng, lat = bd_to_gcj(float(x['lng']), float(x['lat']))
    if not contains(prepared[parent], lng, lat): rejected += 1; continue
    lng, lat = gcj_to_wgs(lng, lat)
    labels.append([round(lng, 5), round(lat, 5), x['name'], 4]); accepted += 1

def center_of_geometry(geometry):
    rings = [poly[0] for poly in polygons(geometry) if poly and len(poly[0]) >= 4]
    if not rings: return None
    ring = max(rings, key=lambda r: abs(sum(r[i][0]*r[i+1][1]-r[i+1][0]*r[i][1] for i in range(len(r)-1))))
    pairs = [(ring[i][0]*ring[i+1][1]-ring[i+1][0]*ring[i][1]) for i in range(len(ring)-1)]
    area6 = 3*sum(pairs)
    if not area6: return None
    lng = sum((ring[i][0]+ring[i+1][0])*cross for i, cross in enumerate(pairs))/area6
    lat = sum((ring[i][1]+ring[i+1][1])*cross for i, cross in enumerate(pairs))/area6
    return lng, lat

for filename, field, level in [('taiwan-counties.json', 'county', 3), ('taiwan-townships.json', 'town', 4)]:
    data = json.loads((ROOT / filename).read_text(encoding='utf-8'))
    for f in data.get('features', []):
        point = center_of_geometry(f['geometry'])
        name = f.get('properties', {}).get(field)
        if point and name:
            labels.append([round(point[0], 5), round(point[1], 5), name.replace('臺', '台'), level])

metadata = {'county_count': sum(x[3] == 3 for x in labels), 'town_count': sum(x[3] == 4 for x in labels), 'rejected_geocodes': rejected, 'missing_parent': missing_parent}
output = 'window.ADMIN_LABEL_DATA = ' + json.dumps({'labels': labels, 'metadata': metadata}, ensure_ascii=False, separators=(',', ':')) + ';\n'
(ROOT / 'admin-labels.js').write_text(output, encoding='utf-8')
print('RESULT', json.dumps(metadata, ensure_ascii=False), flush=True)
