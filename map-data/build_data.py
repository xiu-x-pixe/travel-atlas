"""Build browser-loadable offline boundaries and city labels from DataV GeoJSON."""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
boundaries = json.loads((ROOT / 'china-provinces.geojson').read_text(encoding='utf-8'))
codes = [f['properties']['adcode'] for f in boundaries['features'] if isinstance(f['properties'].get('adcode'), int)]
major = set('北京 天津 上海 重庆 石家庄 太原 呼和浩特 沈阳 长春 哈尔滨 南京 杭州 合肥 福州 南昌 济南 郑州 武汉 长沙 广州 南宁 海口 成都 贵阳 昆明 拉萨 西安 兰州 西宁 银川 乌鲁木齐 台北 香港 澳门 深圳 青岛 厦门 大连 苏州 宁波'.split())
special = [('北京',116.405285,39.904989),('天津',117.190182,39.125596),('上海',121.472644,31.231706),('重庆',106.504962,29.533155),('台北',121.509062,25.044332),('香港',114.173355,22.320048),('澳门',113.54909,22.198951)]

def read_cities(code):
    if code in (110000, 120000, 310000, 500000, 710000, 810000, 820000):
        return []
    with urlopen(f'https://geo.datav.aliyun.com/areas_v3/bound/{code}_full.json', timeout=45) as response:
        data = json.load(response)
    result = []
    for feature in data.get('features', []):
        props = feature.get('properties', {})
        point = props.get('center')
        if point and props.get('name') and len(point) == 2:
            name = props['name'].removesuffix('市').removesuffix('地区').removesuffix('自治州').removesuffix('盟')
            result.append({'name': name, 'lng': point[0], 'lat': point[1], 'major': name in major})
    return result

with ThreadPoolExecutor(max_workers=4) as pool:
    groups = list(pool.map(read_cities, codes))
cities = [city for group in groups for city in group]
cities.extend({'name': name, 'lng': lng, 'lat': lat, 'major': True} for name, lng, lat in special)
payload = {'boundaries': boundaries, 'cities': cities}
(ROOT / 'china-data.js').write_text('window.CHINA_MAP_DATA = ' + json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
print(f"Saved {len(boundaries['features'])} boundary features and {len(cities)} city labels")
