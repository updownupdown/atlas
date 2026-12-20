#!/usr/bin/env python3
"""Atlas data pipeline.

Builds every data file the app ships with from open data, by rule, with no
hand-picked lists. Run from the repo root:

    python3 pipeline/build.py

Inputs are downloaded into pipeline/.cache (git-ignored). Outputs go to
public/data and public/flags and are committed.

Sources
- Natural Earth (public domain): countries, marine areas, physical regions,
  rivers, lakes, populated places, states and provinces, bathymetry.
- mledoze/countries (ODbL 1.0): names, alternative spellings, capitals,
  regions, land borders, area, landlocked.
- flag-icons (MIT): flag SVGs.
"""
import json, math, os, re, shutil, subprocess, sys, unicodedata, urllib.request
from collections import defaultdict

from shapely.geometry import shape, mapping, Point
from shapely.ops import unary_union, nearest_points

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'pipeline', '.cache')
OUT = os.path.join(ROOT, 'public', 'data')
FLAGS = os.path.join(ROOT, 'public', 'flags')
TMP = os.path.join(CACHE, 'tmp')
NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
MLEDOZE = 'https://raw.githubusercontent.com/mledoze/countries/master/countries.json'
MAPSHAPER = os.path.join(ROOT, 'node_modules', '.bin', 'mapshaper')

for d in (CACHE, OUT, FLAGS, TMP):
    os.makedirs(d, exist_ok=True)


def fetch(name, url=None):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        url = url or NE + name
        print('download', url)
        urllib.request.urlretrieve(url, path)
    return path


def load(name):
    return json.load(open(fetch(name)))['features']


def write_json(name, obj):
    path = os.path.join(OUT, name)
    with open(path, 'w') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    print('wrote', name, os.path.getsize(path) // 1024, 'KB')


def mapshaper(layers, out, simplify, quant=1e5):
    """layers: list of (layername, features). Writes one TopoJSON file."""
    files = []
    for lname, feats in layers:
        p = os.path.join(TMP, lname + '.json')
        json.dump({'type': 'FeatureCollection', 'features': feats}, open(p, 'w'))
        files.append(p)
    cmd = [MAPSHAPER, '-i', 'combine-files', *files,
           '-simplify', 'weighted', simplify, 'keep-shapes', 'planar',
           '-filter-slivers', 'min-area=0.01km2',
           '-o', 'format=topojson', 'quantization=%d' % quant,
           os.path.join(OUT, out)]
    subprocess.run(cmd, check=True, capture_output=True)
    print('wrote', out, os.path.getsize(os.path.join(OUT, out)) // 1024, 'KB')


def r(x, n=3):
    return round(x, n)


def nice(name):
    """Natural Earth sometimes stores labels in capitals; turn them into title case."""
    if not name:
        return name
    name = name.replace('MTS.', 'MOUNTAINS').replace('RA.', 'RANGE').replace('PEN.', 'PENINSULA')
    if name.upper() == name:
        small = {'of', 'the', 'and', 'de', 'do', 'al', 'du', 'des', 'la', 'del'}
        words = name.lower().split(' ')
        name = ' '.join(w if (i and w in small) else w[:1].upper() + w[1:] for i, w in enumerate(words))
        name = re.sub(r"’([A-Z])", lambda m: '’' + m.group(1).lower(), name)
    return name.strip()


def fold(s):
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', ' ', s.lower()).strip()


KM_PER_DEG = 111.32


def geo_area_km2(geom):
    """Approximate area on the sphere, good to a few percent."""
    lat = geom.representative_point().y
    # integrate per polygon by its own latitude for big shapes
    total = 0.0
    polys = geom.geoms if hasattr(geom, 'geoms') else [geom]
    for p in polys:
        c = p.representative_point().y
        total += p.area * math.cos(math.radians(c)) * KM_PER_DEG ** 2
    return total


def line_length_km(geom):
    total = 0.0
    lines = geom.geoms if hasattr(geom, 'geoms') else [geom]
    for ln in lines:
        cs = list(ln.coords)
        for (x1, y1), (x2, y2) in zip(cs, cs[1:]):
            total += haversine(y1, x1, y2, x2)
    return total


def haversine(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0 * 2 * math.asin(min(1, math.sqrt(a)))


def anchor(geom):
    """A point inside the shape (or on the line) used for labels and scoring."""
    if geom.geom_type in ('LineString', 'MultiLineString'):
        return geom.interpolate(0.5, normalized=True)
    if hasattr(geom, 'geoms'):
        geom = max(geom.geoms, key=lambda g: g.area)
    return geom.representative_point()


def feat(fid, geom, props=None):
    return {'type': 'Feature', 'id': fid, 'properties': {'id': fid, **(props or {})}, 'geometry': mapping(geom)}


# ---------------------------------------------------------------- countries
print('== countries')
md = json.load(open(fetch('countries.json', MLEDOZE)))
by3 = {c['cca3']: c for c in md}
NE_TO_ID = {'KOS': 'UNK', 'SOL': 'SOM', 'CYN': 'CYP', 'CNM': 'CYP', 'ESB': 'CYP', 'WSB': 'CYP', 'USG': 'CUB'}
OBSERVERS = {'VAT', 'PSE'}

ne10 = load('ne_10m_admin_0_countries.geojson')
geoms = defaultdict(list)
popest = {}
neutral = []
for f in ne10:
    p = f['properties']
    a3 = p['ADM0_A3']
    cid = NE_TO_ID.get(a3) or (a3 if a3 in by3 else (p['ISO_A3_EH'] if p['ISO_A3_EH'] in by3 else None))
    g = shape(f['geometry']).buffer(0)
    if not cid:
        neutral.append(g)
        continue
    geoms[cid].append(g)
    popest[cid] = popest.get(cid, 0) + (p['POP_EST'] or 0)


def core_bounds(g):
    """Bounds of a country's main landmass and the land near it, so far-off
    islands and territories don't zoom maps out to the whole world."""
    parts = list(g.geoms) if hasattr(g, 'geoms') else [g]
    if len(parts) == 1:
        return g.bounds
    parts.sort(key=lambda q: q.area, reverse=True)
    big = parts[0]
    bx = big.bounds
    reach = max(8.0, (bx[2] - bx[0]) * 0.6, (bx[3] - bx[1]) * 0.6)
    keep = [q for q in parts if q.area >= big.area * 0.25 or q.distance(big) <= reach]
    xs = [q.bounds for q in keep]
    return (min(b[0] for b in xs), min(b[1] for b in xs), max(b[2] for b in xs), max(b[3] for b in xs))


countries = []
cfeats = []
for cid, gl in geoms.items():
    c = by3[cid]
    g = unary_union(gl)
    main = bool(c.get('unMember')) or cid in OBSERVERS
    pt = anchor(g)
    area = c.get('area') or geo_area_km2(g)
    names = {c['name']['common'], c['name']['official']}
    alt = [s for s in c.get('altSpellings', []) if len(s) > 2 and s not in names]
    minx, miny, maxx, maxy = core_bounds(g)
    countries.append({
        'id': cid, 'iso2': c['cca2'].lower(), 'name': c['name']['common'],
        'official': c['name']['official'], 'alt': sorted(set(alt)),
        'capital': c.get('capital', []), 'region': c.get('region', ''),
        'subregion': c.get('subregion', ''), 'pop': popest.get(cid, 0), 'area': round(area),
        'landlocked': bool(c.get('landlocked')), 'main': main,
        'neighbours': [b for b in c.get('borders', []) if b in geoms],
        'at': [r(pt.x), r(pt.y)], 'bbox': [r(minx, 2), r(miny, 2), r(maxx, 2), r(maxy, 2)],
        'size': round(math.sqrt(area / math.pi)),
    })
    cfeats.append(feat(cid, g))
# neighbours must be symmetric
ids = {c['id'] for c in countries}
nb = defaultdict(set)
for c in countries:
    for b in c['neighbours']:
        nb[c['id']].add(b); nb[b].add(c['id'])
for c in countries:
    c['neighbours'] = sorted(nb[c['id']] & ids)
countries.sort(key=lambda c: c['name'])
print(len(countries), 'countries,', sum(c['main'] for c in countries), 'in the main set')

land = unary_union([shape(f['geometry']).buffer(0) for f in ne10])
neutral_g = unary_union(neutral)
mapshaper([('countries', cfeats), ('neutral', [feat('neutral', neutral_g)])], 'world-hi.json', '12%')
mapshaper([('countries', cfeats), ('neutral', [feat('neutral', neutral_g)])], 'world-lo.json', '2.2%')
cgeom = {f['id']: shape(f['geometry']) for f in cfeats}

# ------------------------------------------------------------ physical sets
print('== physical')
layers = defaultdict(list)   # layer -> [feature meta]
pfeats = defaultdict(list)   # topo layer -> [geojson features]
used_ids = set()


PREFIX = {'oceans': 'oc', 'seas': 'sea', 'straits': 'st', 'ranges': 'rg', 'rivers': 'rv', 'lakes': 'lk',
          'islands': 'is', 'deserts': 'ds', 'provinces': 'pv'}


def slug(layer, name):
    base = PREFIX[layer] + ':' + fold(name).replace(' ', '-')
    s, i = base, 2
    while s in used_ids:
        s, i = f'{base}-{i}', i + 1
    used_ids.add(s)
    return s


def in_countries(g, limit=8):
    hits = []
    for cid, cg in cgeom.items():
        if cg.bounds[0] > g.bounds[2] or cg.bounds[2] < g.bounds[0] or cg.bounds[1] > g.bounds[3] or cg.bounds[3] < g.bounds[1]:
            continue
        try:
            inter = cg.intersection(g)
        except Exception:
            continue
        if not inter.is_empty:
            w = inter.length if g.geom_type.endswith('LineString') else inter.area
            hits.append((w, cid))
    hits.sort(reverse=True)
    return [h[1] for h in hits[:limit]]


def add(layer, topo, name, g, kind, alt=None, extra=None):
    if g.is_empty:
        return
    fid = slug(layer, name)
    pt = anchor(g)
    is_line = g.geom_type.endswith('LineString')
    size = line_length_km(g) if is_line else math.sqrt(geo_area_km2(g) / math.pi)
    minx, miny, maxx, maxy = g.bounds
    m = {'id': fid, 'name': name, 'kind': kind, 'at': [r(pt.x), r(pt.y)],
         'bbox': [r(minx, 2), r(miny, 2), r(maxx, 2), r(maxy, 2)], 'size': round(size)}
    if alt:
        m['alt'] = alt
    if extra:
        m.update(extra)
    m['countries'] = in_countries(g if is_line else g.buffer(0.05))
    layers[layer].append(m)
    pfeats[topo].append(feat(fid, g))
    return m


def near_land(g, km):
    return land.distance(g) * KM_PER_DEG <= km


marine = load('ne_10m_geography_marine_polys.geojson')
mg = [(f['properties'], shape(f['geometry']).buffer(0)) for f in marine]

# oceans: merge North/South halves into one ocean
oceans = defaultdict(list)
for p, g in mg:
    if p['featurecla'] == 'ocean':
        n = re.sub(r'^(North|South)\s+', '', nice(p['name_en'] or p['name']).title())
        oceans[n].append(g)
for n, gl in sorted(oceans.items()):
    add('oceans', 'water', n, unary_union(gl), 'Ocean')

water_named = []  # (name, geom) for the joins game
for p, g in mg:
    cla, rank = p['featurecla'], p['scalerank']
    name = nice(p['name_en'] or p['name'])
    if not name:
        continue
    lat = anchor(g).y
    if cla in ('sea', 'gulf', 'bay') and rank <= 2 and lat > -60 and near_land(g, 50):
        add('seas', 'water', name, g, cla.title())
    if cla in ('strait', 'channel') and rank <= 5 and lat > -60:
        add('straits', 'water', name, g, cla.title())
    if cla in ('ocean', 'sea', 'strait', 'channel') or (cla in ('gulf', 'bay') and rank <= 3):
        water_named.append((name if cla != 'ocean' else re.sub(r'^(North|South)\s+', '', name.title()), cla, g))

# joins: the bodies of water on either side of each strait
for s in layers['straits']:
    sg = next(g for n, c, g in water_named if n == s['name'])
    cands = []
    buf = sg.buffer(0.15)
    for n, c, g in water_named:
        if n == s['name'] or c in ('strait', 'channel'):
            continue
        if sg.distance(g) < 0.3:
            inter = buf.intersection(g)
            if inter.is_empty:
                inter = nearest_points(sg, g)[1]
            cands.append((inter.area, n, inter.centroid))
    cands.sort(key=lambda x: -x[0])
    # the two bodies of water should touch the strait at opposite ends
    minx, miny, maxx, maxy = sg.bounds
    span = math.hypot(maxx - minx, maxy - miny)
    joins = []
    for area, n, cpt in cands:
        if n in [j[0] for j in joins]:
            continue
        if not joins or cpt.distance(joins[0][1]) >= span * 0.35:
            joins.append((n, cpt))
        if len(joins) == 2:
            break
    s['joins'] = [j[0] for j in joins]

regions = load('ne_10m_geography_regions_polys.geojson')
RULES = [
    ('ranges', 'Range/mtn', 2, 'Mountain range'),
    ('islands', 'Island', 3, 'Island'),
    ('islands', 'Pen/cape', 2, 'Peninsula'),
    ('deserts', 'Desert', 3, 'Desert'),
    ('deserts', 'Plain', 2, 'Plain'),
    ('deserts', 'Plateau', 2, 'Plateau'),
    ('deserts', 'Basin', 3, 'Basin'),
]
rg = defaultdict(list)
for f in regions:
    p = f['properties']
    for layer, cla, rank, kind in RULES:
        if p['FEATURECLA'] == cla and p['SCALERANK'] <= rank:
            g = shape(f['geometry']).buffer(0)
            if anchor(g).y < -60:
                continue
            name = nice(p['NAME_EN'] or p['NAME'])
            rg[(layer, name, kind)].append(g)
for (layer, name, kind), gl in sorted(rg.items()):
    add(layer, 'regions', name, unary_union(gl), kind)

# rivers: merge segments by name, keep the long ones
rivers = load('ne_10m_rivers_lake_centerlines.geojson')
# Natural Earth names some rivers differently along their course
RIVER_SAME = {'Ertis': 'Irtysh', 'Yellow': 'Huang', 'Nu': 'Salween', 'Verkhniy Yenisey': 'Yenisey', 'Dihang': 'Brahmaputra', 'Tongtian': 'Yangtze', 'Za': 'Mekong',
              'Godävari': 'Godavari', 'Mahäna Nadï': 'Mahanadi', 'Truma': 'Struma'}
# delta branches and named headwaters that would read as rivers of their own
RIVER_SKIP = re.compile(r'Branch|Protoka|Bratul|Delta|Borcea|Mountain Nile|Albert Nile|Victoria Nile|Tuotuo|Damqogkanbab|Ideriyn|^Grande$')
# English names people know, with the source names kept as accepted answers
RIVER_NAME = {'Zapadnaya Dvina': ('Daugava', ['Western Dvina', 'Zapadnaya Dvina']), 'Nizhnyaya Tunguska': ('Lower Tunguska', ['Nizhnyaya Tunguska']), 'Amazonas': ('Amazon', ['Amazonas']), 'Huang': ('Yellow River', ['Huang He', 'Huang']), 'Negro': ('Rio Negro', ['Negro'])}
rv = defaultdict(list)
extra = defaultdict(list)
for f in rivers:
    p = f['properties']
    if p['featurecla'] not in ('River', 'Lake Centerline'):
        continue
    n = re.sub(r'\s+', ' ', p['name_en'] or p['name'] or '').strip()
    if not n:
        continue
    if RIVER_SKIP.search(n):
        continue
    n = RIVER_SAME.get(n, n)
    if p['featurecla'] == 'River' and p['scalerank'] <= 5:
        rv[n].append(shape(f['geometry']))
    else:
        extra[n].append(shape(f['geometry']))
for n, gl in sorted(rv.items()):
    g = unary_union(gl)
    # Add the river's minor sections (headwaters, stretches through reservoirs)
    # when they join up with it. Same-named rivers elsewhere stay out.
    pending = list(extra.get(n, []))
    grew = True
    while pending and grew:
        grew = False
        for q in list(pending):
            if q.distance(g) < 0.05:
                g = unary_union([g, q])
                pending.remove(q)
                grew = True
    if line_length_km(g) >= 900:
        shown, alt = RIVER_NAME.get(n, (n, None))
        add('rivers', 'rivers', shown, g, 'River', alt=alt)

lakes = load('ne_10m_lakes.geojson')
lk = defaultdict(list)
for f in lakes:
    p = f['properties']
    if p['featurecla'] in ('Lake', 'Reservoir', 'Alkaline Lake') and p['scalerank'] <= 4 and (p['name_en'] or p['name']):
        lk[p['name_en'] or p['name']].append(shape(f['geometry']).buffer(0))
for n, gl in sorted(lk.items()):
    g = unary_union(gl)
    if geo_area_km2(g) >= 900 and not re.search(r'Bay$|Channel$|^Laguna|^Syvash', n):
        add('lakes', 'lakes', n, g, 'Reservoir' if re.search(r'Reservoir|Vodokhranilishche|Dam\b', n) else 'Lake')

# states and provinces: Canada and the United States
print('== provinces')
adm1 = load('ne_50m_admin_1_states_provinces.geojson')
for f in adm1:
    p = f['properties']
    if p['adm0_a3'] in ('CAN', 'USA') and p['name'] != 'District of Columbia':
        add('provinces', 'provinces', p['name'], shape(f['geometry']).buffer(0),
            'Province' if p['adm0_a3'] == 'CAN' and p['type_en'] == 'Province' else ('Territory' if p['adm0_a3'] == 'CAN' else 'State'))

# cities
print('== cities')
places = load('ne_10m_populated_places_simple.geojson')
cities = []
capitals = {}
for f in places:
    p = f['properties']
    a3 = NE_TO_ID.get(p['adm0_a3'], p['adm0_a3'])
    big = p['pop_max'] >= 3_000_000
    cap = p['adm0cap'] == 1 and a3 in ids
    if not (big or cap):
        continue
    name = p['name']
    c = {'id': 'c:' + fold(name).replace(' ', '-') + '-' + a3.lower(), 'name': name, 'country': a3,
         'at': [r(p['longitude']), r(p['latitude'])], 'pop': int(p['pop_max']), 'capital': bool(cap), 'big': big}
    if any(x['id'] == c['id'] for x in cities):
        continue
    cities.append(c)
    if cap:
        capitals.setdefault(a3, []).append(c['id'])
cities.sort(key=lambda c: -c['pop'])
for c in cities:
    if c['big']:
        layers['cities'].append({'id': c['id'], 'name': c['name'], 'kind': 'City', 'at': c['at'], 'size': 15,
                                 'countries': [c['country']], 'pop': c['pop']})
print(len(cities), 'cities,', len(layers['cities']), 'in the big-city set')
for c in countries:
    c['capitalAt'] = None
    for cid in capitals.get(c['id'], []):
        city = next(x for x in cities if x['id'] == cid)
        if not c['capital'] or fold(city['name']) in [fold(x) for x in c['capital']] or len(capitals[c['id']]) == 1:
            c['capitalAt'] = city['at']
            break

# peaks (shown as points on the relief view)
peaks = []
for f in load('ne_10m_geography_regions_elevation_points.geojson'):
    p = f['properties']
    if p['featurecla'] == 'mountain' and p['scalerank'] <= 5 and p['elevation'] and p['name']:
        x, y = f['geometry']['coordinates']
        name = re.sub(r'\s+volcano$', '', nice(p['name_en'] or p['name']), flags=re.I)
        if re.search(r'Mountains|Range', name) or any(q['name'] == name for q in peaks):
            continue
        peaks.append({'name': name, 'at': [r(x), r(y)], 'elev': int(p['elevation'])})
        pid = 'pk:' + fold(name).replace(' ', '-')
        cs = in_countries(Point(x, y).buffer(0.05))
        layers['peaks'].append({'id': pid, 'name': name, 'kind': 'Mountain', 'at': [r(x), r(y)], 'size': 15,
                                'bbox': [r(x - 0.3, 2), r(y - 0.3, 2), r(x + 0.3, 2), r(y + 0.3, 2)],
                                'countries': cs, 'elev': int(p['elevation'])})
peaks.sort(key=lambda q: -q['elev'])
layers['peaks'].sort(key=lambda q: -q['elev'])

# bathymetry for the sea colouring
print('== bathymetry')
bathy = []
for fname, depth in (('ne_10m_bathymetry_K_200.geojson', 200), ('ne_10m_bathymetry_H_3000.geojson', 3000)):
    g = unary_union([shape(f['geometry']).buffer(0) for f in load(fname)])
    bathy.append(feat('d%d' % depth, g, {'depth': depth}))

# Lakes are simplified on their own, by distance, so a mid-sized lake like Lac
# Saint-Jean keeps its shape instead of losing it to the big oceans' share
mapshaper([(k, v) for k, v in pfeats.items() if k != 'lakes'], 'physical-rest.json', '11%')
lk_in = os.path.join(TMP, 'lakes.json')
json.dump({'type': 'FeatureCollection', 'features': pfeats['lakes']}, open(lk_in, 'w'))
lk_out = os.path.join(TMP, 'lakes.topo.json')
subprocess.run([MAPSHAPER, '-i', lk_in, '-simplify', 'weighted', 'interval=0.008', 'keep-shapes', 'planar',
                '-o', 'format=topojson', 'quantization=100000', lk_out], check=True, capture_output=True)
subprocess.run([MAPSHAPER, '-i', 'combine-files', os.path.join(OUT, 'physical-rest.json'), lk_out,
                '-o', 'format=topojson', 'quantization=100000', os.path.join(OUT, 'physical.json')], check=True, capture_output=True)
os.remove(os.path.join(OUT, 'physical-rest.json'))
print('wrote physical.json', os.path.getsize(os.path.join(OUT, 'physical.json')) // 1024, 'KB')
mapshaper([('depth', bathy)], 'depth.json', '1.2%', 1e4)

# post-processing accuracy fixes for missing/misaligned capitals, aliases, casing, and strait joins
CAP_AT_FIX = {
    'BEN': [2.628, 6.497], 'BDI': [29.925, -3.428], 'GNQ': [10.824, 1.592],
    'NRU': [166.931, -0.547], 'PSE': [35.203, 31.903], 'SSD': [31.582, 4.859],
    'TZA': [35.752, -6.163], 'ZAF': [28.227, -25.705],
}
ALT_ADD = {
    'CPV': ['Cabo Verde'], 'CZE': ['Czech Republic'], 'GNQ': ['Malabo'], 'TUR': ['Turkey'],
}
CAP_FIX = {
    'SWZ': ['Mbabane', 'Lobamba'], 'MNG': ['Ulaanbaatar', 'Ulan Bator'],
}
CAP_ADD = {'BOL': 'La Paz', 'LKA': 'Sri Jayawardenepura Kotte'}
LAYER_RENAME = {
    'horn of Africa': 'Horn of Africa', 'Pamir mountains': 'Pamir Mountains',
    'Amazon basin': 'Amazon Basin', 'Atlantic coastal plain': 'Atlantic Coastal Plain',
    'Congo basin': 'Congo Basin', 'Murray–Darling basin': 'Murray–Darling Basin',
    'Pontic-Caspian steppe': 'Pontic-Caspian Steppe', 'Indian subcontinent': 'Indian Subcontinent',
}
LAYER_ALT = {
    'lk:nyanza': ('Lake Victoria', ['Victoria', 'Nyanza', 'Victoria Nyanza']),
    'lk:eyre-north': ('Lake Eyre', ['Kati Thanda', 'Eyre North']),
}
JOINS_FIX = {
    'Strait of Gibraltar': ['Atlantic Ocean', 'Mediterranean Sea'],
    'Yucatán Channel': ['Caribbean Sea', 'Gulf of Mexico'],
    "M'Clure Strait": ['Beaufort Sea', 'Arctic Ocean'],
}
for c in countries:
    if c['id'] in CAP_AT_FIX:
        c['capitalAt'] = CAP_AT_FIX[c['id']]
    for a in ALT_ADD.get(c['id'], []):
        if a not in c['alt'] and c['name'] != a:
            c['alt'].append(a)
    c['alt'] = sorted(set(c['alt']))
    if c['id'] in CAP_FIX:
        c['capital'] = CAP_FIX[c['id']]
    if c['id'] in CAP_ADD and CAP_ADD[c['id']] not in c['capital']:
        c['capital'].append(CAP_ADD[c['id']])
for c in cities:
    c['name'] = re.sub(r'\s+', ' ', c['name']).strip()
for lname, lst in layers.items():
    for it in lst:
        if it['id'] in LAYER_ALT:
            it['name'], it['alt'] = LAYER_ALT[it['id']]
        else:
            it['name'] = LAYER_RENAME.get(re.sub(r'\s+', ' ', it['name']).strip(), re.sub(r'\s+', ' ', it['name']).strip())
for s in layers['straits']:
    if s['name'] in JOINS_FIX:
        s['joins'] = JOINS_FIX[s['name']]

for k, v in layers.items():
    print(k, len(v))
print('joins sample', [(s['name'], s['joins']) for s in layers['straits']])

write_json('atlas.json', {
    'countries': countries, 'cities': cities, 'peaks': peaks, 'layers': layers,
    'sources': [
        {'name': 'Natural Earth', 'licence': 'Public domain', 'url': 'https://www.naturalearthdata.com/'},
        {'name': 'mledoze/countries', 'licence': 'ODbL 1.0', 'url': 'https://github.com/mledoze/countries'},
        {'name': 'flag-icons', 'licence': 'MIT', 'url': 'https://github.com/lipis/flag-icons'},
    ],
})

# flags
src = os.path.join(ROOT, 'node_modules', 'flag-icons', 'flags', '4x3')
n = 0
for c in countries:
    s = os.path.join(src, c['iso2'] + '.svg')
    if os.path.exists(s):
        shutil.copy(s, os.path.join(FLAGS, c['iso2'] + '.svg')); n += 1
    else:
        print('no flag for', c['name'])
print(n, 'flags')

# detail for close views: province and state lines everywhere, and the smaller lakes
print('== detail')
adm = [{'type': 'Feature', 'properties': {'a3': f['properties']['adm0_a3']}, 'geometry': f['geometry']}
       for f in load('ne_10m_admin_1_states_provinces.geojson') if f['geometry']]
# the same 10m lakes as the game uses, so close up the outline matches the quiz shape
small_lakes = [{'type': 'Feature', 'properties': {}, 'geometry': f['geometry']}
               for f in load('ne_10m_lakes.geojson') if f['properties']['featurecla'] not in ('Playa',)]
ap, lp, lo, ao = (os.path.join(TMP, n) for n in ('adm1.json', 'lakes50.json', 'lakes-s.geojson', 'adm1-lines.geojson'))
json.dump({'type': 'FeatureCollection', 'features': adm}, open(ap, 'w'))
json.dump({'type': 'FeatureCollection', 'features': small_lakes}, open(lp, 'w'))
subprocess.run([MAPSHAPER, '-i', ap, '-simplify', '2.5%', 'weighted', 'keep-shapes', 'planar',
                '-innerlines', "where=A.a3 == B.a3", '-rename-layers', 'adm1',
                '-o', ao, 'format=geojson', 'precision=0.001'], check=True, capture_output=True)
subprocess.run([MAPSHAPER, '-i', lp, '-filter', 'this.area > 80000000', '-simplify', 'weighted', 'interval=0.014', 'keep-shapes', 'planar',
                '-filter-slivers', 'min-area=40km2', '-rename-layers', 'lakes',
                '-o', lo, 'format=geojson', 'precision=0.001'], check=True, capture_output=True)
subprocess.run([MAPSHAPER, '-i', 'combine-files', ao, lo, '-o', os.path.join(OUT, 'detail.json'),
                'format=topojson', 'quantization=1e5'], check=True, capture_output=True)
print('wrote detail.json', os.path.getsize(os.path.join(OUT, 'detail.json')) // 1024, 'KB')
