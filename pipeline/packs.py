#!/usr/bin/env python3
"""Atlas packs: closer looks at countries, regions and themes.

Builds public/data/packs/index.json and one file per pack, by rule from
Natural Earth (public domain), with no hand-picked place lists. A pack names
only its area (countries or a box) and which kinds of place it holds. Run
from the repo root after pipeline/build.py:

    python3 pipeline/packs.py
"""
import json, math, os, re, subprocess, unicodedata, urllib.request
from collections import defaultdict

from shapely.geometry import shape, mapping, Point, box as sbox
from shapely.ops import unary_union, linemerge
from shapely.prepared import prep

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'pipeline', '.cache')
OUT = os.path.join(ROOT, 'public', 'data', 'packs')
TMP = os.path.join(CACHE, 'tmp-packs')
NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
MAPSHAPER = os.path.join(ROOT, 'node_modules', '.bin', 'mapshaper')
for d in (CACHE, OUT, TMP):
    os.makedirs(d, exist_ok=True)


def fetch(name):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        print('download', name)
        urllib.request.urlretrieve(NE + name, path)
    return path


def load(name):
    return json.load(open(fetch(name)))['features']


KM = 111.32


def r(x, n=3):
    return round(x, n)


def fold(s):
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', ' ', s.lower()).strip()


def nice(name):
    if not name:
        return name
    name = re.sub(r'\bMTS?\.', 'MOUNTAINS', name)
    name = name.replace('RA.', 'RANGE').replace('PEN.', 'PENINSULA').replace('PLAT.', 'PLATEAU')
    if name.upper() == name:
        small = {'of', 'the', 'and', 'de', 'do', 'al', 'du', 'des', 'la', 'del', 'di'}
        words = name.lower().split(' ')
        name = ' '.join(w if (i and w in small) else w[:1].upper() + w[1:] for i, w in enumerate(words))
    return re.sub(r'\s+', ' ', name).strip()


def area_km2(g):
    polys = g.geoms if hasattr(g, 'geoms') else [g]
    return sum(p.area * math.cos(math.radians(p.representative_point().y)) * KM ** 2 for p in polys)


def hav(a, b):
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    dp, dl = p2 - p1, math.radians(b[0] - a[0])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371 * 2 * math.asin(min(1, math.sqrt(h)))


def length_km(g):
    lines = g.geoms if hasattr(g, 'geoms') else [g]
    return sum(hav(a, b) for ln in lines for a, b in zip(ln.coords, list(ln.coords)[1:]))


def anchor(g):
    if g.geom_type in ('LineString', 'MultiLineString'):
        if g.geom_type == 'MultiLineString':
            g = max(g.geoms, key=lambda x: x.length)
        return g.interpolate(0.5, normalized=True)
    if g.geom_type == 'Point':
        return g
    if hasattr(g, 'geoms'):
        g = max(g.geoms, key=lambda x: x.area)
    return g.representative_point()


# ------------------------------------------------------------------ sources
print('== loading')
countries = {}
for f in load('ne_10m_admin_0_countries.geojson'):
    p = f['properties']
    a3 = {'KOS': 'UNK', 'SOL': 'SOM'}.get(p['ADM0_A3'], p['ADM0_A3'])
    g = shape(f['geometry']).buffer(0)
    countries[a3] = unary_union([countries[a3], g]) if a3 in countries else g
atlas = json.load(open(os.path.join(ROOT, 'public', 'data', 'atlas.json')))
known = {c['id']: c for c in atlas['countries']}
region_of = {c['id']: c['subregion'] or c['region'] for c in atlas['countries']}
continent_of = {c['id']: c['region'] for c in atlas['countries']}

admin1 = load('ne_10m_admin_1_states_provinces.geojson')
places = load('ne_10m_populated_places_simple.geojson')
lakes = [(f['properties'], shape(f['geometry']).buffer(0)) for f in load('ne_10m_lakes.geojson') if f['properties'].get('name')]
rivers_raw = defaultdict(list)
for f in load('ne_10m_rivers_lake_centerlines.geojson'):
    p = f['properties']
    n = p.get('name_en') or p.get('name')
    if n and p['featurecla'] == 'River':
        rivers_raw[(nice(n), p['scalerank'] // 3)].append((p['scalerank'], shape(f['geometry'])))
regions = [(f['properties'], shape(f['geometry']).buffer(0)) for f in load('ne_10m_geography_regions_polys.geojson')]
peaks = [f['properties'] for f in load('ne_10m_geography_regions_elevation_points.geojson') if f['properties']['featurecla'] == 'mountain' and f['properties'].get('name')]
marine = [(f['properties'], shape(f['geometry']).buffer(0)) for f in load('ne_10m_geography_marine_polys.geojson')]

# one geometry per river name, joined where its pieces touch
rivers = []
for (n, _), parts in rivers_raw.items():
    g = unary_union([pg for _, pg in parts])
    if g.geom_type == 'MultiLineString':
        g = linemerge(g)
    rivers.append((n, min(s for s, _ in parts), g))


def country_at(pt):
    for cid, g in countries.items():
        if cid in known and g.bounds[0] <= pt.x <= g.bounds[2] and g.bounds[1] <= pt.y <= g.bounds[3] and g.contains(pt):
            return cid
    best = min(((g.distance(pt), cid) for cid, g in countries.items() if cid in known), default=(9, None))
    return best[1] if best[0] < 1.5 else None


# ------------------------------------------------------------------ pack builder
# frames that suit a phone better than the full extent (far-off islands left out)
BOX_OVERRIDE = {'usa': (-127, 23, -66, 50), 'australia': (112, -44.5, 154.5, -10), 'pacific': (138, -30, 232, 22), 'japan': (128, 30, 146, 45.6), 'canada': (-141, 41.6, -52.6, 76)}


class Pack:
    def __init__(self, pid, area):
        self.id, self.area, self.sets, self.feats, self.ids = pid, area, [], defaultdict(list), set()

    def slug(self, pre, name):
        base = f'{self.id}:{pre}:' + fold(name).replace(' ', '-')
        s, i = base, 2
        while s in self.ids:
            s, i = f'{base}-{i}', i + 1
        self.ids.add(s)
        return s

    def place(self, pre, name, g, kind, layer, alt=None, extra=None):
        name = re.sub(r'\s+', ' ', name).strip()
        fid = self.slug(pre, name)
        pt = anchor(g)
        is_line = g.geom_type.endswith('LineString')
        size = length_km(g) if is_line else (8 if g.geom_type == 'Point' else math.sqrt(area_km2(g) / math.pi))
        m = {'id': fid, 'name': name, 'kind': kind, 'at': [r(pt.x), r(pt.y)], 'size': max(1, round(size)), 'countries': []}
        if g.geom_type != 'Point':
            b = g.bounds
            m['bbox'] = [r(b[0], 2), r(b[1], 2), r(b[2], 2), r(b[3], 2)]
            self.feats[layer].append({'type': 'Feature', 'properties': {'id': fid}, 'geometry': mapping(g)})
        if alt:
            m['alt'] = alt
        if extra:
            m.update(extra)
        return m

    def add_set(self, key, label, base, items, icon, min_n=3):
        items = [i for i in items if i]
        if len(items) >= min_n:
            self.sets.append({'key': key, 'label': label, 'base': base, 'icon': icon, 'items': items})

    def write(self, meta):
        files = []
        for lname, feats in self.feats.items():
            p = os.path.join(TMP, f'{self.id}-{lname}.json')
            json.dump({'type': 'FeatureCollection', 'features': feats}, open(p, 'w'))
            files.append(p)
        topo = None
        if files:
            out = os.path.join(TMP, self.id + '.topo.json')
            subprocess.run([MAPSHAPER, '-i', 'combine-files', *files, '-simplify', 'weighted', meta.get('simplify', '12%'), 'keep-shapes', 'planar',
                            '-o', 'format=topojson', 'quantization=100000', out], check=True, capture_output=True)
            topo = json.load(open(out))
            # mapshaper names layers after the files
            topo['objects'] = {k.split('-', 1)[-1] if '-' in k else k: v for k, v in topo['objects'].items()}
        doc = {'id': self.id, 'sets': self.sets, 'topo': topo}
        path = os.path.join(OUT, self.id + '.json')
        json.dump(doc, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
        b = BOX_OVERRIDE.get(self.id) or self.area.bounds
        INDEX.append({**{k: v for k, v in meta.items() if k != 'simplify'}, 'id': self.id, 'box': [r(b[0], 2), r(b[1], 2), r(b[2], 2), r(b[3], 2)],
                      'sets': [{'key': s['key'], 'label': s['label'], 'base': s['base'], 'icon': s['icon'], 'n': len(s['items'])} for s in self.sets],
                      'kb': os.path.getsize(path) // 1024})
        print(f"  {self.id}: {', '.join(f'{s['label']} {len(s['items'])}' for s in self.sets)} ({os.path.getsize(path) // 1024} KB)")


INDEX = []
_prep = {}


def within(area, pad):
    k = (id(area), pad)
    # keep the area itself so its id can't be reused by another shape
    if k not in _prep or _prep[k][0] is not area:
        _prep[k] = (area, prep(area.buffer(pad) if pad else area))
    return _prep[k][1]


def inside_share(g, area):
    try:
        if g.geom_type.endswith('LineString'):
            return g.intersection(area).length / max(g.length, 1e-9)
        return g.intersection(area).area / max(g.area, 1e-9)
    except Exception:
        return 0


def clip_line(g, area):
    try:
        c = g.intersection(area.buffer(0.05))
    except Exception:
        return None
    if c.is_empty or not c.geom_type.endswith('LineString'):
        if c.geom_type == 'GeometryCollection':
            ls = [x for x in c.geoms if x.geom_type.endswith('LineString')]
            c = unary_union(ls) if ls else None
        else:
            return None
    return c


# ------------------------------------------------------------------ set makers
def set_provinces(pk, a3s, label='Provinces and states', group=None, drop_types=(), keep=None):
    groups = defaultdict(list)
    for f in admin1:
        p = f['properties']
        if p['adm0_a3'] not in a3s or p['type_en'] in drop_types:
            continue
        if keep and not keep(p):
            continue
        key = group(p) if group else (p.get('name_en') or p['name'])
        if key:
            groups[key].append(shape(f['geometry']).buffer(0))
    items = []
    for name, gs in sorted(groups.items()):
        g = unary_union(gs)
        items.append(pk.place('pv', re.sub(r' (Prefecture|Province|Region|Department)$', '', nice(name)), g, 'Province', 'provinces'))
    pk.add_set('provinces', label, 'provinces', items, 'map')


def set_cities(pk, area, n, label='Cities', min_pop=50000, capitals_only=False, a3s=None):
    seen, items = set(), []
    pts = []
    zone = within(area, 0.02)
    for f in places:
        p = f['properties']
        pt = Point(p['longitude'], p['latitude'])
        if a3s and p['adm0_a3'] not in a3s:
            continue
        if not zone.contains(pt):
            continue
        cap = p['featurecla'].startswith('Admin-0 capital')
        if capitals_only and not cap:
            continue
        if not capitals_only and (p['pop_max'] or 0) < min_pop:
            continue
        pts.append((-(p['pop_max'] or 0), p, pt, cap))
    for _, p, pt, cap in sorted(pts, key=lambda x: x[0]):
        k = fold(p['name'])
        if k in seen:
            continue
        seen.add(k)
        items.append(pk.place('c', p['name'], pt, 'Capital' if cap else 'City', 'points', extra={'pop': p['pop_max']}))
        if len(items) >= n:
            break
    pk.add_set('capitals' if capitals_only else 'cities', label, 'cities', items, 'capital' if capitals_only else 'city')


def set_seats(pk, a3s, area, label='Capitals'):
    """Capitals of the provinces or states, plus the national capital."""
    items, seen = [], set()
    zone = within(area, 0.05)
    for f in places:
        p = f['properties']
        if p['adm0_a3'] not in a3s:
            continue
        if not (p['featurecla'].startswith('Admin-1') or p['featurecla'].startswith('Admin-0 capital')):
            continue
        pt = Point(p['longitude'], p['latitude'])
        if not zone.contains(pt) or fold(p['name']) in seen:
            continue
        seen.add(fold(p['name']))
        items.append(pk.place('cap', p['name'], pt, 'Capital', 'points', extra={'pop': p['pop_max'], 'of': p.get('adm1name')}))
    items.sort(key=lambda m: -(m.get('pop') or 0))
    pk.add_set('seats', label, 'cities', items[:60], 'capital')


def lake_name(n):
    if re.search(r'\b(lake|lac|lago|laguna|lough|loch|see|sea|ozero|reservoir|bay|channel|sound|lagoon|tso|co|hu|nuur|göl|gölü|lagoa)\b', n, re.I):
        return n
    return 'Lake ' + n


def set_lakes(pk, area, n, min_km2=60):
    items = []
    for p, g in lakes:
        if not within(area, 0).intersects(g):
            continue
        share = inside_share(g, area)
        if share < 0.3:
            continue
        a = area_km2(g)
        if a < min_km2:
            continue
        items.append((a, lake_name(nice(p.get('label') or p['name'])), g))
    merged = defaultdict(list)
    for a, name, g in items:
        merged[name].append((a, g))
    out = sorted(((sum(a for a, _ in v), k, unary_union([g for _, g in v])) for k, v in merged.items()), reverse=True)[:n]
    pk.add_set('lakes', 'Lakes', 'lakes', [pk.place('lk', k, g, 'Lake', 'lakes') for _, k, g in out], 'lake')


RIVER_ALIAS = {'Amazonas': 'Amazon', 'Godävari': 'Godavari', 'Mahäna Nadï': 'Mahanadi', 'Truma': 'Struma', 'Huang': 'Yellow', 'Ertis': 'Irtysh', 'Dihang': 'Brahmaputra', 'Tongtian': 'Yangtze', 'Za': 'Mekong'}
RIVER_SKIP = re.compile(r'Branch|Protoka|Bratul|Delta|Borcea|Mountain Nile|Albert Nile|Victoria Nile|Tuotuo|Damqogkanbab|Ideriyn')


def set_rivers(pk, area, n, min_km=150):
    out = []
    for name, rank, g in rivers:
        if RIVER_SKIP.search(name):
            continue
        name = RIVER_ALIAS.get(name, name)
        if not within(area, 0).intersects(g):
            continue
        c = clip_line(g, area)
        if c is None:
            continue
        L = length_km(c)
        if L < min_km:
            continue
        out.append((L - rank * 40, name, c))
    out.sort(key=lambda x: x[0], reverse=True)
    seen, keep = set(), []
    for o in out:
        if o[1] not in seen:
            seen.add(o[1])
            keep.append(o)
    pk.add_set('rivers', 'Rivers', 'rivers', [pk.place('rv', nm, g, 'River', 'rivers') for _, nm, g in keep[:n]], 'river')


LANDFORM = {'Range/mtn': 'Mountains', 'Plateau': 'Plateau', 'Plain': 'Plain', 'Desert': 'Desert', 'Basin': 'Basin', 'Lowland': 'Lowland',
            'Tundra': 'Tundra', 'Valley': 'Valley', 'Peninsula': 'Peninsula', 'Pen/cape': 'Peninsula', 'Delta': 'Delta', 'Wetlands': 'Wetland',
            'Foothills': 'Foothills', 'Gorge': 'Gorge', 'Depression': 'Depression', 'Isthmus': 'Isthmus', 'Geoarea': 'Region', 'Coast': 'Coast'}


def set_landforms(pk, area, n, classes=LANDFORM, key='landforms', label='Landforms', icon='mountain', share=0.45):
    out = []
    for p, g in regions:
        kind = classes.get(p['FEATURECLA'])
        if not kind or not p.get('NAME'):
            continue
        if not within(area, 0).intersects(g) or inside_share(g, area) < share:
            continue
        name = nice(p.get('NAME_EN') or p['NAME'])
        out.append((p['SCALERANK'], -area_km2(g), name, kind, g))
    out.sort(key=lambda x: x[:2])
    seen, items = set(), []
    for _, _, name, kind, g in out:
        if fold(name) in seen:
            continue
        seen.add(fold(name))
        items.append(pk.place('lf', name, g, kind, 'land'))
        if len(items) >= n:
            break
    pk.add_set(key, label, 'ranges', items, icon)


def set_islands(pk, area, n, share=0.6):
    set_landforms(pk, area, n, {'Island': 'Island', 'Island group': 'Islands'}, 'islands', 'Islands', 'island', share)


def set_peaks(pk, area, n, label='Mountains'):
    out = []
    zone = within(area, 0.1)
    for p in peaks:
        pt = Point(p['long_x'], p['lat_y'])
        if not zone.contains(pt):
            continue
        out.append((-(p['elevation'] or 0), p, pt))
    out.sort(key=lambda x: x[0])
    seen, items = set(), []
    for _, p, pt in out:
        name = nice(p.get('name_en') or p['name'])
        if fold(name) in seen:
            continue
        seen.add(fold(name))
        items.append(pk.place('pk', name, pt, 'Mountain', 'points', extra={'elev': p['elevation']}))
        if len(items) >= n:
            break
    pk.add_set('peaks', label, 'peaks', items, 'peak')


def set_countries(pk, cids, label='Countries'):
    items = [{'id': c, 'country': True} for c in cids if c in known]
    pk.add_set('countries', label, 'countries', items, 'flag', 3)


def set_seas(pk, area, n, classes=('sea', 'gulf', 'bay'), key='seas', label='Seas and gulfs', share=0.4, icon='water', base='seas'):
    out = []
    for p, g in marine:
        if p['featurecla'] not in classes:
            continue
        name = nice(p.get('name_en') or p['name'])
        if not name or not within(area, 0).intersects(g) or inside_share(g, area) < share:
            continue
        out.append((p['scalerank'], -area_km2(g), name, p['featurecla'].title(), g))
    out.sort(key=lambda x: x[:2])
    seen, items = set(), []
    for _, _, name, kind, g in out:
        if fold(name) in seen:
            continue
        seen.add(fold(name))
        items.append(pk.place('sea', name, g, kind, 'water'))
        if len(items) >= n:
            break
    pk.add_set(key, label, base, items, icon)


def cunion(a3s):
    return unary_union([countries[a] for a in a3s]).simplify(0.02)


# ------------------------------------------------------------------ country packs
print('== country packs')
COUNTRY = [
    ('canada', 'Canada', ['CAN'], {}),
    ('usa', 'United States', ['USA'], {}),
    ('mexico', 'Mexico', ['MEX'], {}),
    ('brazil', 'Brazil', ['BRA'], {}),
    ('uk-ireland', 'UK and Ireland', ['GBR', 'IRL'], {}),
    ('france', 'France', ['FRA'], {}),
    ('germany', 'Germany', ['DEU'], {}),
    ('italy', 'Italy', ['ITA'], {}),
    ('india', 'India', ['IND'], {}),
    ('china', 'China', ['CHN'], {}),
    ('japan', 'Japan', ['JPN'], {}),
    ('australia', 'Australia', ['AUS'], {}),
]
for pid, name, a3s, _ in COUNTRY:
    area = cunion(a3s)
    if pid == 'france':
        area = area.intersection(sbox(-6, 41, 10, 52))  # mainland and Corsica
    if pid == 'usa':
        area = area.intersection(sbox(-180, 18, -60, 72))
    pk = Pack(pid, area)
    if pid == 'france':
        set_provinces(pk, a3s, 'Regions', group=lambda p: p['region'], drop_types=('Overseas department',))
    elif pid == 'italy':
        set_provinces(pk, a3s, 'Regions', group=lambda p: p['region'])
    elif pid == 'uk-ireland':
        set_provinces(pk, a3s, 'Nations and regions', group=lambda p: ('Wales' if p['geonunit'] == 'Wales' else {'East': 'East of England'}.get(p['region'], p['region']) if p['geonunit'] == 'England' else p['geonunit']) if p['adm0_a3'] == 'GBR' else None)
        set_provinces(pk, ['IRL'], 'Irish counties', group=lambda p: re.sub(r'\s+(City|County)$', '', p['name']))
        pk.sets[-1]['key'] = 'counties'
    elif pid == 'japan':
        set_provinces(pk, a3s, 'Prefectures')
    elif pid in ('usa', 'brazil', 'mexico', 'germany', 'australia', 'india'):
        set_provinces(pk, a3s, 'States and territories' if pid in ('australia', 'india') else 'States')
    elif pid == 'china':
        set_provinces(pk, a3s, 'Provinces and regions')
    else:
        set_provinces(pk, a3s, 'Provinces and territories')
    if pid != 'uk-ireland':
        set_seats(pk, a3s, area, 'Capitals')
    set_cities(pk, area, 40, min_pop=60000, a3s=a3s)
    small = pid in ('uk-ireland', 'germany', 'italy', 'france', 'japan')
    set_lakes(pk, area, 20, 30 if small else 150)
    set_rivers(pk, area, 15, 50 if small else 200)
    set_seas(pk, area.buffer(1.2), 10, ('sea', 'gulf', 'bay', 'strait', 'channel', 'sound'), 'seas', 'Seas and coasts', 0.2)
    set_landforms(pk, area, 14)
    set_peaks(pk, area, 12)
    set_islands(pk, area, 14)
    pk.write({'name': name, 'group': 'country', 'countries': a3s, 'simplify': '10%'})

# ------------------------------------------------------------------ closer looks
print('== closer looks')
# Ontario
on = unary_union([shape(f['geometry']).buffer(0) for f in admin1 if f['properties']['adm0_a3'] == 'CAN' and f['properties']['name'] == 'Ontario'])
pk = Pack('ontario', on)
set_cities(pk, on, 30, min_pop=15000, a3s=['CAN'])
set_lakes(pk, on.buffer(0.1), 25, 40)
set_rivers(pk, on, 15, 100)
set_landforms(pk, on, 10, share=0.15)
set_islands(pk, on.buffer(0.2), 10, 0.3)
pk.write({'name': 'Ontario', 'group': 'closer', 'within': 'canada', 'simplify': '14%'})

# The Alps
alps = unary_union([g for p, g in regions if p.get('NAME') and fold(p['NAME']) == 'alps'])
alps_area = alps.buffer(0.6)
pk = Pack('alps', alps_area)
set_countries(pk, ['FRA', 'MCO', 'ITA', 'CHE', 'LIE', 'DEU', 'AUT', 'SVN'], 'Alpine countries')
set_peaks(pk, alps.buffer(0.15), 15, 'Peaks')
set_lakes(pk, alps_area, 15, 20)
set_rivers(pk, alps_area, 12, 60)
set_cities(pk, alps_area, 25, min_pop=40000)
set_landforms(pk, alps_area, 12, share=0.3)
pk.write({'name': 'The Alps', 'group': 'closer', 'simplify': '16%'})

# The Caribbean
car_box = sbox(-89, 9.5, -59, 27.5)
car = [c for c in known if known[c]['subregion'] == 'Caribbean' or c in ('BLZ', 'BHS')]
pk = Pack('caribbean', car_box)
set_countries(pk, car, 'Countries and territories')
set_cities(pk, car_box, 40, 'Capitals', capitals_only=True, a3s=car)
set_islands(pk, car_box, 25, 0.5)
set_cities(pk, cunion([c for c in car if c in countries]), 25, min_pop=80000, a3s=car)
set_seas(pk, car_box.buffer(3), 10, ('sea', 'gulf', 'bay', 'strait', 'channel', 'sound'), share=0.3)
pk.write({'name': 'The Caribbean', 'group': 'closer', 'simplify': '20%'})

# Pacific islands
pac = [c for c in known if known[c]['subregion'] in ('Melanesia', 'Micronesia', 'Polynesia')]
pac_area = cunion([c for c in pac if c in countries]).buffer(1.5)
pk = Pack('pacific', pac_area)
set_countries(pk, pac, 'Countries and territories')
set_cities(pk, pac_area, 30, 'Capitals', capitals_only=True, a3s=pac)
set_islands(pk, pac_area, 30, 0.5)
set_seas(pk, pac_area.buffer(4), 10, ('sea', 'gulf', 'bay', 'strait', 'channel', 'sound'), share=0.2)
pk.write({'name': 'Pacific islands', 'group': 'closer', 'simplify': '30%'})

# The Balkans
bal = ['ALB', 'BIH', 'BGR', 'HRV', 'GRC', 'UNK', 'MNE', 'MKD', 'SRB', 'SVN', 'ROU']
bal_area = cunion([c for c in bal if c in countries])
pk = Pack('balkans', bal_area)
set_countries(pk, bal)
set_cities(pk, bal_area, 15, 'Capitals', capitals_only=True, a3s=bal)
set_cities(pk, bal_area, 30, min_pop=80000, a3s=bal)
set_rivers(pk, bal_area, 14, 120)
set_lakes(pk, bal_area, 10, 25)
set_landforms(pk, bal_area, 12, share=0.3)
set_peaks(pk, bal_area, 12)
set_islands(pk, bal_area.buffer(0.3), 12, 0.5)
pk.write({'name': 'The Balkans', 'group': 'closer', 'simplify': '12%'})

# East African lakes
ea_box = sbox(26.5, -16.5, 42, 5.5)
ea = ['UGA', 'KEN', 'TZA', 'RWA', 'BDI', 'COD', 'MWI', 'ZMB', 'MOZ', 'ETH', 'SSD', 'SOM']
pk = Pack('east-africa', ea_box)
set_lakes(pk, ea_box, 20, 80)
set_countries(pk, ea)
set_rivers(pk, ea_box, 12, 150)
set_peaks(pk, ea_box, 12)
set_cities(pk, ea_box, 25, min_pop=100000, a3s=ea)
set_landforms(pk, ea_box, 10, share=0.3)
pk.write({'name': 'East African lakes', 'group': 'closer', 'simplify': '12%'})

# ------------------------------------------------------------------ around the world
print('== around the world')
CONTS = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania']
CLABEL = {'Africa': 'Africa', 'Americas': 'The Americas', 'Asia': 'Asia', 'Europe': 'Europe', 'Oceania': 'Oceania', 'Antarctic': 'Antarctica'}
CICON = {'Africa': 'globe', 'Americas': 'globe', 'Asia': 'globe', 'Europe': 'globe', 'Oceania': 'globe', 'Antarctic': 'globe'}
WORLD = sbox(-180, -90, 180, 90)


def by_continent(pk, label_kind, base, cands, n_each, icon):
    """cands: [(rank, name, kind, geom)]. Splits by continent of the anchor."""
    buckets = defaultdict(list)
    for rank, name, kind, g in sorted(cands, key=lambda x: x[0]):
        cid = country_at(anchor(g))
        cont = continent_of.get(cid, 'Antarctic' if anchor(g).y < -60 else None)
        if cid == 'RUS' and anchor(g).x > 60:
            cont = 'Asia'  # Siberia
        if cid == 'FRA' and not (-6 < anchor(g).x < 10 and 41 < anchor(g).y < 52):
            cont = None  # overseas France
        if cont:
            buckets[cont].append((name, kind, g))
    for cont in CONTS + ['Antarctic']:
        seen, items = set(), []
        for name, kind, g in buckets.get(cont, []):
            if fold(name) in seen:
                continue
            seen.add(fold(name))
            layer = 'points' if g.geom_type == 'Point' else 'rivers' if g.geom_type.endswith('LineString') else 'areas'
            items.append(pk.place(base[:2], name, g, kind, layer))
            if len(items) >= n_each:
                break
        pk.add_set(fold(cont).replace(' ', '-'), CLABEL[cont], base, items, CICON[cont], 5)


pk = Pack('mountains', WORLD)
by_continent(pk, 'Mountains', 'peaks', [(-(p['elevation'] or 0), nice(p.get('name_en') or p['name']), 'Mountain', Point(p['long_x'], p['lat_y'])) for p in peaks], 15, 'peak')
rg = sorted(((p['SCALERANK'], -area_km2(g), nice(p.get('NAME_EN') or p['NAME']), g) for p, g in regions if p['FEATURECLA'] == 'Range/mtn' and p.get('NAME')), key=lambda x: x[:2])
seen, items = set(), []
for _, _, n, g in rg:
    if fold(n) not in seen:
        seen.add(fold(n))
        items.append(pk.place('rg', n, g, 'Mountain range', 'areas'))
pk.add_set('ranges', 'Mountain ranges', 'ranges', items[:40], 'mountain')
pk.write({'name': 'Mountains and volcanoes', 'group': 'world', 'simplify': '10%'})

pk = Pack('islands', WORLD)
by_continent(pk, 'Islands', 'islands', [(p['SCALERANK'] * 1e7 - area_km2(g), nice(p.get('NAME_EN') or p['NAME']), 'Island' if p['FEATURECLA'] == 'Island' else 'Islands', g)
                                        for p, g in regions if p['FEATURECLA'] in ('Island', 'Island group') and p.get('NAME')], 18, 'island')
pk.write({'name': 'Islands', 'group': 'world', 'simplify': '8%'})

pk = Pack('rivers', WORLD)
wr = {}
for n, rank, g in rivers:
    if rank > 6 or RIVER_SKIP.search(n):
        continue
    n = RIVER_ALIAS.get(n, n)
    L = length_km(g)
    if L < 400:
        continue
    if n not in wr or L > wr[n][0]:
        wr[n] = (L, g)
by_continent(pk, 'Rivers', 'rivers', [(-L, n, 'River', g) for n, (L, g) in wr.items()], 16, 'river')
pk.write({'name': 'Rivers', 'group': 'world', 'simplify': '10%'})

pk = Pack('seas', WORLD)
set_seas(pk, WORLD, 60, ('sea', 'gulf', 'bay', 'ocean'), 'seas', 'Seas and gulfs', 0)
set_seas(pk, WORLD, 40, ('strait', 'channel', 'sound', 'passage'), 'straits', 'Straits and channels', 0, 'strait', 'straits')
pk.write({'name': 'Seas and straits', 'group': 'world', 'simplify': '8%'})

pk = Pack('deserts', WORLD)
set_landforms(pk, WORLD, 50, {'Desert': 'Desert'}, 'deserts', 'Deserts', 'desert', 0)
set_landforms(pk, WORLD, 40, {'Plain': 'Plain', 'Lowland': 'Lowland', 'Tundra': 'Tundra', 'Basin': 'Basin'}, 'plains', 'Plains and basins', 'plain', 0)
set_landforms(pk, WORLD, 40, {'Plateau': 'Plateau'}, 'plateaus', 'Plateaus', 'mountain', 0)
pk.write({'name': 'Deserts and plains', 'group': 'world', 'simplify': '8%'})

pk = Pack('cities', WORLD)
cands = []
for f in places:
    p = f['properties']
    if (p['pop_max'] or 0) >= 1_500_000 and p['adm0_a3'] in known:
        cands.append((-(p['pop_max']), p['name'], 'City', Point(p['longitude'], p['latitude'])))
by_continent(pk, 'Cities', 'cities', cands, 30, 'city')
pk.write({'name': 'World cities', 'group': 'world', 'simplify': '10%'})

json.dump(INDEX, open(os.path.join(OUT, 'index.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print('wrote index.json with', len(INDEX), 'packs')
