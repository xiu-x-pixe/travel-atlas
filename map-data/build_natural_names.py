"""Build an offline, natural-feature-only Chinese label dataset.

Sources: GeoNames country extracts (CC BY 4.0) and Natural Earth (public domain).
Only physical feature types are retained; tourism/park names are excluded.
"""
import json
import math
import re
import zipfile
from collections import Counter
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / '.natural_sources'
SOURCE.mkdir(exist_ok=True)
NE_NAMES = ['ne_10m_geography_regions_elevation_points', 'ne_10m_geography_marine_polys', 'ne_10m_lakes', 'ne_10m_rivers_lake_centerlines']
for country in ('CN', 'TW', 'HK', 'MO'):
    path = SOURCE / f'{country}.zip'
    if not path.exists():
        with urlopen(f'https://download.geonames.org/export/dump/{country}.zip', timeout=180) as response:
            path.write_bytes(response.read())
for name in NE_NAMES:
    path = SOURCE / f'{name}.geojson'
    if not path.exists():
        with urlopen(f'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{name}.geojson', timeout=120) as response:
            path.write_bytes(response.read())

CHINESE = re.compile(r'^[\u3400-\u9fff·（）()]{2,20}$')
EXCLUDE = ('风景','風景','景区','景區','景胜','景勝','名胜','名勝','旅游','旅遊','公园','公園','度假','景点','景點','保护区','保護區','观光','觀光','游览','遊覽','游乐','遊樂','休闲','休閒','泳滩','泳灘','浴场','浴場','水库','水庫','人工湖','农场','農場','林场','林場','牧场','牧場','工业','工業','开发区','開發區','园区','園區')
SETTLEMENT_ENDINGS = ('村', '社区', '社區', '街道', '镇', '鎮', '乡', '鄉')
types = {
    ('T','MT'):('mountain', 9), ('T','MTS'):('mountain', 8), ('T','PK'):('mountain', 10),
    ('T','HLL'):('mountain', 11), ('T','HLLS'):('mountain', 10),
    ('T','ISL'):('island', 10), ('T','ISLS'):('island', 8),
    ('H','STM'):('river', 9), ('H','STMS'):('river', 9),
    ('H','LK'):('lake', 9), ('H','LKS'):('lake', 9),
    ('H','SEA'):('sea', 6), ('H','BAY'):('sea', 9), ('H','GULF'):('sea', 8),
}
suffixes = {'mountain':('山','峰','岭','嶺','岳','顶','頂','冈','崗','脉','脈'), 'island':('岛','島','屿','嶼','洲','群岛','群島'), 'river':('江','河','溪','川','水','曲','藏布'), 'lake':('湖','泊','池','海','错','錯'), 'sea':('海','湾','灣','海峡','海峽')}
traditional = set('灣島嶼嶺錯黃長濤龍雲巒峽')
labels = []
seen = set()
def add(name, lng, lat, kind, min_zoom, priority):
    if not isinstance(name, str) or not CHINESE.fullmatch(name) or name.endswith(SETTLEMENT_ENDINGS) or any(word in name for word in EXCLUDE): return
    if not (65 <= lng <= 143 and 2 <= lat <= 58): return
    key = (name, kind, round(lng, 2), round(lat, 2))
    if key in seen: return
    seen.add(key)
    labels.append([round(lng, 5), round(lat, 5), name, kind, min_zoom, priority])

def choose_name(names, kind):
    names = [n.strip() for n in names if CHINESE.fullmatch(n.strip()) and not n.strip().endswith(SETTLEMENT_ENDINGS) and not any(word in n for word in EXCLUDE)]
    if not names: return None
    return min(enumerate(names), key=lambda pair: (not pair[1].endswith(suffixes[kind]), sum(c in traditional for c in pair[1]), pair[0]))[1]

for country in ('CN','TW','HK','MO'):
    with zipfile.ZipFile(SOURCE / f'{country}.zip') as archive, archive.open(f'{country}.txt') as stream:
        for raw in stream:
            parts = raw.decode('utf-8').rstrip('\n').split('\t')
            if len(parts) < 17 or (parts[6],parts[7]) not in types: continue
            kind, min_zoom = types[(parts[6],parts[7])]
            name = choose_name([parts[1], *parts[3].split(',')], kind)
            if not name: continue
            try: lat, lng = float(parts[4]), float(parts[5])
            except ValueError: continue
            priority = 50
            if name == '海南岛' and 108 < lng < 112 and 18 < lat < 21: min_zoom, priority = 5, 5
            if name == '珠江' and 112 < lng < 115 and 22 < lat < 24: min_zoom, priority = 5, 5
            if name == '泰山' and 116 < lng < 118 and 35 < lat < 37: min_zoom, priority = 6, 10
            if name == '黄山' and 117 < lng < 119 and 29 < lat < 31: min_zoom, priority = 6, 10
            add(name, lng, lat, kind, min_zoom, priority)

def load(name):
    return json.loads((SOURCE / f'{name}.geojson').read_text(encoding='utf-8'))['features']

def ring_centroid(ring):
    pairs = [ring[i][0]*ring[i+1][1]-ring[i+1][0]*ring[i][1] for i in range(len(ring)-1)]
    area6 = 3*sum(pairs)
    if not area6: return None
    return (sum((ring[i][0]+ring[i+1][0])*v for i,v in enumerate(pairs))/area6,
            sum((ring[i][1]+ring[i+1][1])*v for i,v in enumerate(pairs))/area6)

def polygon_center(geometry):
    coords = geometry['coordinates']
    polygons = [coords] if geometry['type'] == 'Polygon' else coords if geometry['type'] == 'MultiPolygon' else []
    rings = [p[0] for p in polygons if p and len(p[0]) >= 4]
    if not rings: return None
    largest = max(rings, key=lambda r: abs(sum(r[i][0]*r[i+1][1]-r[i+1][0]*r[i][1] for i in range(len(r)-1))))
    return ring_centroid(largest)

provinces = json.loads((ROOT / 'china-provinces.geojson').read_text(encoding='utf-8'))['features']
polys = []
for feature in provinces:
    if feature['properties'].get('adcode') == '100000_JD': continue
    g = feature['geometry']; groups = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    for poly in groups:
        if not poly or not poly[0]: continue
        ring = poly[0]; xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
        polys.append(((min(xs),min(ys),max(xs),max(ys)),ring))
def in_china(lng, lat):
    for (x0,y0,x1,y1),ring in polys:
        if not (x0 <= lng <= x1 and y0 <= lat <= y1): continue
        inside = False; prev = ring[-1]
        for current in ring:
            x1,y1=prev[:2]; x2,y2=current[:2]
            if (y1>lat)!=(y2>lat) and lng<(x2-x1)*(lat-y1)/(y2-y1)+x1: inside=not inside
            prev=current
        if inside: return True
    return False

for feature in load('ne_10m_geography_regions_elevation_points'):
    p = feature['properties']; g = feature['geometry']; name = p.get('name_zh')
    if g['type'] != 'Point' or p.get('featurecla') != 'mountain' or not name: continue
    lng,lat=g['coordinates'][:2]
    if in_china(lng,lat) or name in ('珠穆朗玛峰','玉山','长白山'):
        add(name,lng,lat,'mountain',max(4,min(8,int(p.get('scalerank') or 6))),10)

for feature in load('ne_10m_lakes'):
    p=feature['properties']; name=p.get('name_zh'); point=polygon_center(feature['geometry'])
    if not name or not point or not in_china(*point): continue
    if 'reservoir' in str(p.get('featurecla','')).lower(): continue
    add(name,*point,'lake',max(4,min(9,int(p.get('scalerank') or 2)+2)),12)

seas = {'南海','东海','黄海','渤海','北部湾','台湾海峡','琼州海峡'}
for feature in load('ne_10m_geography_marine_polys'):
    p=feature['properties']; name=p.get('name_zh'); point=polygon_center(feature['geometry'])
    if name in seas and point: add(name,*point,'sea',3 if name in {'南海','东海','黄海','渤海'} else 5,4)

river_names = {'Yangtze':'长江', 'Huang':'黄河', 'Pearl':'珠江', 'Songhua':'松花江', 'Heilong Jiang':'黑龙江', 'Lancang':'澜沧江', 'Nu':'怒江', 'Yarlung':'雅鲁藏布江', 'Han':'汉江', 'Huai':'淮河', 'Xiang':'湘江', 'Gan':'赣江', 'Yalu':'鸭绿江', 'Tarim':'塔里木河', 'Irtysh':'额尔齐斯河', 'Hai':'海河', 'Liao':'辽河', 'Yalong':'雅砻江'}
best = {}
for feature in load('ne_10m_rivers_lake_centerlines'):
    p=feature['properties']; name=river_names.get(p.get('name'))
    if not name or p.get('featurecla') != 'River': continue
    g=feature['geometry']; lines=[g['coordinates']] if g['type']=='LineString' else g['coordinates'] if g['type']=='MultiLineString' else []
    for line in lines:
        line=[point for point in line if 65 <= point[0] <= 143 and 2 <= point[1] <= 58]
        if len(line)<2: continue
        lengths=[math.hypot((line[i+1][0]-line[i][0])*math.cos(math.radians(line[i][1])),line[i+1][1]-line[i][1]) for i in range(len(line)-1)]
        length=sum(lengths)
        if length <= best.get(name,(0,None))[0]: continue
        half=length/2; acc=0; point=line[len(line)//2]
        for index,segment in enumerate(lengths):
            if acc+segment>=half:
                ratio=(half-acc)/segment if segment else 0
                point=[line[index][0]+ratio*(line[index+1][0]-line[index][0]),line[index][1]+ratio*(line[index+1][1]-line[index][1])];break
            acc+=segment
        best[name]=(length,point)
for name,(_,point) in best.items():
    if in_china(*point): add(name,*point,'river',3 if name in ('长江','黄河') else 5,3)

for feature in provinces:
    if feature['properties'].get('adcode') == 710000:
        center=polygon_center(feature['geometry'])
        if center: add('台湾岛',*center,'island',5,5)
        break

labels.sort(key=lambda x: (x[5],x[4],x[2]))
meta={'counts':dict(Counter(x[3] for x in labels)), 'sources':['GeoNames CC BY 4.0','Natural Earth public domain','DataV Taiwan geometry']}
(ROOT / 'natural-names.js').write_text('window.NATURAL_NAME_DATA = '+json.dumps({'labels':labels,'metadata':meta},ensure_ascii=False,separators=(',',':'))+';\n',encoding='utf-8')
print(json.dumps(meta,ensure_ascii=False))
