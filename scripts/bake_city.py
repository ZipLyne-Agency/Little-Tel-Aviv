"""Bakes the still city (buildings, streets, parks, beach, sea, street names) into public/data.
Local metres: x east, z south, around ORIGIN. Run by scripts/bake.sh."""
import json, math, os, glob, collections, pickle, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np, shapely, pyarrow.parquet as pq, mapbox_earcut as earcut
from shapely import STRtree
import shapely.ops
from shapely.ops import linemerge

C = os.path.expanduser('~/Library/Caches/tlv-live/')
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data')
LON0, LAT0 = 34.79, 32.07
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110900
W, S, E, N = 34.700, 31.985, 34.915, 32.135
X0, X1, Z0, Z1 = (W-LON0)*KX, (E-LON0)*KX, -(N-LAT0)*KZ, -(S-LAT0)*KZ
FRAME = shapely.box(X0, Z0, X1, Z1)
BT, GT = 1000, 2500   # building and ground tile sizes, m

def proj(g):
    return shapely.transform(g, lambda p: np.column_stack(((p[:, 0]-LON0)*KX, -(p[:, 1]-LAT0)*KZ)))

def table(t, cols):
    T = pq.read_table(C+f'overture/{t}.parquet', columns=cols+['geometry'])
    g = proj(shapely.from_wkb(T['geometry'].to_numpy(zero_copy_only=False)))
    return {c: T[c].to_pylist() for c in cols}, g

def polys(g):
    p = shapely.get_parts(g)
    return p[shapely.get_type_id(p) == 3]

def whole(g):
    """The polygon's parts without inner rings: a block around a courtyard is cut in two through it, so the courtyard stays open."""
    out = []
    for p in polys(g):
        yard = [r for r in p.interiors if shapely.Polygon(r).area > 25]
        if not yard: out.append(shapely.Polygon(p.exterior)); continue
        p = shapely.Polygon(p.exterior, yard); x = shapely.Polygon(yard[0]).centroid.x; a, b, c, d = p.bounds
        out += whole(shapely.intersection(p, shapely.box(a-1, b-1, x, d+1)))+whole(shapely.intersection(p, shapely.box(x, b-1, c+1, d+1)))
    return out

def plans():
    """Every building as an outline and a height. The city's own survey leads, and OpenStreetMap by way of Overture fills in the rest and checks it."""
    geo, hgt, flo = [], [], []
    for f in sorted(glob.glob(C+'gis/b*.geojson')):
        for ft in json.load(open(f))['features']:
            if not ft['geometry']: continue
            q = ft['properties']; geo.append(shapely.geometry.shape(ft['geometry'])); hgt.append(q['gova_simplex_2019'] or 0); flo.append(q['ms_komot'] or 0)
    city = shapely.make_valid(proj(np.array(geo))); hgt, flo = np.array(hgt, float), np.array(flo, float); area = shapely.area(city)
    d, o = table('building', ['height', 'num_floors', 'is_underground', 'level'])
    o = shapely.make_valid(o); up = ~np.array([bool(x) or (l or 0) < 0 for x, l in zip(d['is_underground'], d['level'])]); of = np.array([f or 0 for f in d['num_floors']], float)
    i, j = STRtree(o).query(city, predicate='intersects'); k = up[j]; i, j = i[k], j[k]; part = shapely.area(shapely.intersection(city[i], o[j]))
    known = np.zeros(len(city)); np.add.at(known, i, part); known /= np.maximum(area, 1)
    most = np.zeros(len(city)); k = part > .5*area[i]; np.maximum.at(most, i[k], of[j[k]])
    # The survey also lists what lies below a square or a street, such as the car park under Rabin Square. A large single storey that no other
    # map knows is one of those when a street or a square runs over it, or when it could not be seen from the air.
    M = pickle.load(open(C+'osm/net.pkl', 'rb')); skip = {'service', 'footway', 'path', 'steps', 'cycleway', 'corridor', 'construction', 'proposed', 'track', 'elevator', 'platform', 'bridleway'}
    line = proj(np.array([shapely.LineString([M['nodes'][n] for n in w['nodes']]) for w in M['ways'] if w['tags'].get('highway') not in skip | {None} and w['tags'].get('tunnel') in (None, 'no', 'building_passage')]))
    a, b = STRtree(line).query(city, predicate='intersects'); run = np.zeros(len(city)); np.add.at(run, a, shapely.length(shapely.intersection(city[a], line[b])))
    u, g = table('land_use', ['class']); g = shapely.make_valid(g[np.isin(u['class'], ['pedestrian', 'plaza', 'park', 'garden'])]); a, b = STRtree(g).query(city, predicate='intersects')
    square = np.zeros(len(city)); np.maximum.at(square, a, shapely.area(shapely.intersection(city[a], g[b]))/np.maximum(area[a], 1))
    below = (area > 150) & (flo <= 1) & ((known < .1) & ((run > 12) | (square > .6) | (hgt <= 2)) | (known < .35) & (run > 40))
    print('left out as below ground', int(below.sum()), [(round(c.x), round(c.y), round(s)) for c, s in zip(shapely.centroid(city[below]), area[below]) if s > 1000])
    if os.environ.get('SHOW'): print([(round(shapely.centroid(city[k]).x), round(shapely.centroid(city[k]).y), round(area[k]), flo[k], hgt[k], round(known[k], 2), round(run[k]), round(square[k], 1), bool(below[k])) for k in np.nonzero((area > 1500) & (flo <= 2) & (known < .5) & ((run > 8) | (square > .3)))[0]])
    # One number from the air is the highest point, which on a low building can be a mast or the tower next door.
    h = np.where((hgt > 2) & (hgt < 300), hgt, np.maximum(np.maximum(flo, most), 1)*3.3); f = np.maximum(flo, most); odd = (h > 7*f+6) & (f > 1); h[odd] = f[odd]*3.6+1
    print('heights corrected by the number of floors', int(odd.sum()))
    hit = np.unique(STRtree(city[~below]).query(o, predicate='intersects')[0]); keep = up.copy(); keep[hit] = False
    src = [(c, x) for c, x, b in zip(city, h, below) if not b]+[(o[i], d['height'][i] or (of[i] or 3)*3.3) for i in np.nonzero(keep)[0]]
    out = [(shapely.simplify(q, .6), x) for c, x in src for q in whole(c) if q.area >= 28]
    pickle.dump(out, open(C+'osm/plans.pkl', 'wb')); return out

def clear(src):
    """No building stands on a street. Where a street runs under one, the building is opened above it so the buses stay in sight."""
    import paths; from net import FRAME; at, box = paths.bus_places(FRAME, 4); buses = shapely.buffer(shapely.polygons(box[np.abs(at[:, 2]) < 2]), .1)
    road = np.array([p for g in pickle.load(open(C+'osm/roads.pkl', 'rb')) for p in polys(shapely.make_valid(g))]+[*buses]); shapely.prepare(road)
    own = shapely.points([p for l in json.load(open(os.path.join(OUT, '..', 'models', 'landmarks.json'))) for p in l['replaces']])
    g = np.array([q for q, _ in src]); fixed = np.zeros(len(g), bool); fixed[np.unique(STRtree(g).query(own, predicate='within')[1])] = True; fixed[STRtree(g).nearest(own)] = True
    # A platform has its own roof here, and nothing else is built on it.
    H = pickle.load(open(C+'osm/holes.pkl', 'rb')); deck = np.array(polys(shapely.make_valid(H['halts'])).tolist()+polys(shapely.make_valid(H['decks'])).tolist()); shapely.prepare(deck); on = np.zeros(len(g)); i, j = STRtree(deck).query(g, predicate='intersects'); np.add.at(on, i, shapely.area(shapely.intersection(g[i], deck[j])))
    shed = ~fixed & ((on > .3*shapely.area(g)) | (on > 600)); src = [x for x, k in zip(src, shed) if not k]; g, fixed = g[~shed], fixed[~shed]; print('left out over platforms', int(shed.sum()))
    # What spans a cutting stands on the street beside it, though its height was measured from the bottom; a small one there is a leftover.
    pit = shapely.make_valid(H['pit']); shapely.prepare(pit); over = ~fixed & (shapely.area(shapely.intersection(g, pit)) > .6*shapely.area(g)); small = over & (shapely.area(g) < 200)
    src = [(q, max(7, h-7) if o else h) for (q, h), o, z in zip(src, over, small) if not z]; g, fixed = g[~small], fixed[~small]; print('over a cutting', int(over.sum()), 'left out', int(small.sum()))
    i, j = STRtree(road).query(g, predicate='intersects'); by = collections.defaultdict(list)
    for a, b in zip(i, j): by[a].append(b)
    out, cut, gone = [], 0, 0
    for k, (q, h) in enumerate(src):
        r = shapely.union_all(road[by[k]]) if k in by and not fixed[k] else None
        if r is None or shapely.intersection(q, r).area < .3: out.append((q, h)); continue
        # Opening by a metre and a quarter drops the slivers a cut leaves behind.
        rest = shapely.difference(q, r.buffer(.35)).buffer(-1.25, join_style='mitre').buffer(1.25, join_style='mitre'); left = [p for p in whole(rest) if p.area >= 28]; cut += 1; gone += not left
        out += [(shapely.simplify(p, .3), h) for p in left]
    print('buildings cut back from a street', cut, 'gone', gone); return out

# What a building is decides how it is dressed: see `dress` in src/city.ts.
WHITE, HOUSING, HOUSE, OFFICE, TOWER, WORKS, PUBLIC = range(7)
HALF = dict(trunk=10, primary=9, secondary=7.5, tertiary=5.5, pedestrian=4, living_street=3.5, residential=4, unclassified=4)

def kinds(g, h):
    """Use, from the map where it says, otherwise from size and place. Returns the kind and whether the roof is tiled."""
    d, o = table('building', ['subtype', 'class', 'roof_material', 'roof_shape', 'facade_material']); pt = shapely.point_on_surface(g); n = len(g); area = shapely.area(g); c = shapely.get_coordinates(pt)
    rnd = np.abs(np.sin(c[:, 0]*12.9898+c[:, 1]*78.233)*43758.5453) % 1; use = np.full(n, '', object); tiled = np.zeros(n, bool)
    i, j = STRtree(shapely.make_valid(o)).query(pt, predicate='within')
    for a, b in zip(i, j):
        use[a] = d['class'][b] or d['subtype'][b] or ''; tiled[a] |= d['roof_material'][b] == 'roof_tiles' or (d['roof_shape'][b] in ('hipped', 'gabled') and h[a] < 14)
        if d['facade_material'][b] == 'glass': use[a] = 'office'
    u, z = table('land_use', ['subtype', 'class']); ok = np.array([a == 'developed' or b in ('industrial', 'commercial', 'retail') for a, b in zip(u['subtype'], u['class'])]); z = shapely.make_valid(z[ok]); cls = np.array(u['class'], object)[ok]
    zone = np.full(n, '', object); i, j = STRtree(z).query(pt, predicate='within'); zone[i] = cls[j]
    k = np.full(n, HOUSING)
    k[(h < 11) & (area < 420)] = HOUSE
    # The White City: three to five floors, put up in the thirties and forties between the sea, the Yarkon and the old southern quarters.
    white = (h >= 8) & (h < 21) & (c[:, 0] > -2900) & (c[:, 0] < -150) & (c[:, 1] > -3000) & (c[:, 1] < 900) & (rnd < .72); k[white] = WHITE
    k[(h > 34)] = TOWER; k[(h > 52) & (area > 900) & (rnd < .5)] = OFFICE
    k[(area > 1500) & (h < 15) | ((zone == 'industrial') & (h < 24))] = WORKS; k[(zone == 'commercial') & (h > 13)] = OFFICE
    for q, v in ((('office', 'commercial', 'hotel'), OFFICE), (('retail', 'industrial', 'warehouse', 'parking', 'supermarket', 'hangar'), WORKS), (('school', 'kindergarten', 'university', 'hospital', 'synagogue', 'college', 'library', 'public', 'education', 'civic', 'religious', 'medical', 'dormitory', 'church', 'mosque', 'sports_hall', 'government'), PUBLIC)): k[np.isin(use, q)] = v
    k[(k == OFFICE) & (h < 11)] = PUBLIC; k[np.isin(use, ('house', 'detached', 'terrace')) & (h < 14)] = HOUSE
    k[shapely.contains(shapely.make_valid(pickle.load(open(C+'osm/holes.pkl', 'rb'))['pit']), pt) & (area > 200)] = PUBLIC
    # Red tile roofs: where the map has them, and on most of the small old houses south of Allenby.
    old = (k == HOUSE) & (area > 45) & (area < 330) & (c[:, 0] < -1200) & (c[:, 0] > -3300) & (c[:, 1] > 700) & (c[:, 1] < 2600); tiled |= old & (rnd < .55) | (k == HOUSE) & (area > 60) & (area < 260) & (rnd > .86)
    return k, tiled

def fronts(rings_):
    """For every wall: 2 when it faces a main street with room for shops, 1 when it faces any street, 0 otherwise."""
    M = pickle.load(open(C+'osm/net.pkl', 'rb')); W_ = [w for w in M['ways'] if w['tags'].get('highway') in HALF and w['tags'].get('tunnel') in (None, 'no', 'building_passage') and len(w['nodes']) > 1]
    line = proj(np.array([shapely.LineString([M['nodes'][n] for n in w['nodes']]) for w in W_])); kind = [w['tags']['highway'] for w in W_]
    main = np.array([k in ('primary', 'secondary', 'tertiary') or (k == 'pedestrian' and w['tags'].get('area') != 'yes' and 'name' in w['tags']) for k, w in zip(kind, W_)]); half = np.array([HALF[k] for k in kind]); T = STRtree(line)
    a = np.concatenate(rings_); b = np.concatenate([np.roll(r, -1, 0) for r in rings_]); m = (a+b)/2; e = b-a; l = np.hypot(*e.T)+1e-9
    # Rings run so that the outside is on the right-hand side as drawn on the map.
    out = np.column_stack((e[:, 1], -e[:, 0]))/l[:, None]; res = np.zeros(len(m), np.uint8)
    i, j = T.query(shapely.points(m), predicate='dwithin', distance=19); q = shapely.get_coordinates(shapely.line_interpolate_point(line[j], shapely.line_locate_point(line[j], shapely.points(m[i])))); v = q-m[i]; d = np.hypot(*v.T); face = (v*out[i]).sum(1) > .55*d
    ok = face & (d < half[j]+9); np.maximum.at(res, i[ok], np.where(main[j[ok]], 2, 1).astype(np.uint8)); return res

def buildings(src):
    """Per tile: points per building, height with its dress (kind in bits 8 to 10, tiled roof in 11), corners, and what each wall faces."""
    own = []
    for p, h in src:
        r = np.asarray(p.exterior.coords)[:-1]
        if len(r) < 3 or len(r) > 400: continue
        if not shapely.is_ccw(p.exterior): r = r[::-1]
        cx, cz = r.mean(0)
        if X0 < cx < X1 and Z0 < cz < Z1: own.append((r, min(255, round(h)), p, int((cx-X0)//BT), int((cz-Z0)//BT)))
    k, tiled = kinds(np.array([o[2] for o in own]), np.array([o[1] for o in own], float)); f = np.split(fronts([o[0] for o in own]), np.cumsum([len(o[0]) for o in own])[:-1]); tiles = collections.defaultdict(list)
    print('kinds', dict(zip(('white', 'housing', 'house', 'office', 'tower', 'works', 'public'), np.bincount(k, minlength=7).tolist())), 'tiled roofs', int(tiled.sum()), 'shop fronts', int(sum((x == 2).any() for x in f)))
    for (r, h, _, i, j), a, t, w in zip(own, k, tiled, f): tiles[(i, j)].append((r, h | int(a) << 8 | int(t) << 11, w))
    blob, index = bytearray(), []
    for (i, j), bs in sorted(tiles.items()):
        ox, oz = X0+(i+.5)*BT, Z0+(j+.5)*BT
        pts = np.round((np.concatenate([b[0] for b in bs])-[ox, oz])*10).astype('<i2')
        cnt = np.array([len(b[0]) for b in bs], '<u2'); h = np.array([b[1] for b in bs], '<u2')
        index.append([round(ox, 1), round(oz, 1), len(bs), len(pts), len(blob)])
        blob += cnt.tobytes()+h.tobytes()+pts.tobytes()+np.concatenate([b[2] for b in bs]).tobytes(); blob += bytes(-len(blob) % 4)
    open(f'{OUT}/buildings.bin', 'wb').write(blob)
    return {'size': BT, 'tiles': index, 'count': len(own)}

WIDTH = dict(motorway=14, trunk=12, primary=10.5, secondary=9, tertiary=7.5, residential=6, unclassified=6, living_street=5, pedestrian=5)

def layer(name):
    # Rails laid in the street are part of it, so no kerb runs across them.
    if name == 'road': geo = np.array([*pickle.load(open(C+'osm/roads.pkl', 'rb')), pickle.load(open(C+'osm/holes.pkl', 'rb'))['bed']])
    elif name in ('ballast', 'bed'): geo = np.array([pickle.load(open(C+'osm/holes.pkl', 'rb'))['heavy' if name == 'ballast' else 'bed']])
    elif name in ('lot', 'site', 'turf', 'court', 'paving'):
        L = pickle.load(open(C+'osm/lots.pkl', 'rb')); geo = np.array([q for k in ((name,) if name != 'lot' else ('lot', 'terminal')) for q, _ in L.get(k, [])])
    elif name == 'park':
        d, g = table('land_use', ['class']); ok = {'park', 'garden', 'grass', 'village_green', 'recreation_ground', 'dog_park', 'golf_course', 'cemetery', 'meadow', 'orchard'}
        d2, g2 = table('land', ['class'])
        geo = np.concatenate([g[np.array([x in ok for x in d['class']])], g2[np.array([x in {'forest', 'wood', 'grassland'} for x in d2['class']])]])
    elif name == 'sand':
        d, g = table('land', ['class']); geo = g[np.array([x in {'beach', 'sand'} for x in d['class']])]
    else:
        d, g = table('water', ['class', 'subtype'])
        area = shapely.get_type_id(g) % 3 == 0
        geo = g[area & np.array([c != 'swimming_pool' for c in d['class']])]
        riv = g[~area & np.array([s == 'river' for s in d['subtype']])]
        geo = np.concatenate([geo, shapely.buffer(riv, 7)])
    pad = 0 if name != 'water' else 0
    geo = np.concatenate([polys(shapely.make_valid(x)) for x in geo if not x.is_empty]) if len(geo) else geo
    geo = shapely.intersection(geo, FRAME.buffer(pad)); geo = geo[~shapely.is_empty(geo)]
    tree, out = STRtree(geo), []
    for i in range(math.ceil((X1-X0)/GT)):
        for j in range(math.ceil((Z1-Z0)/GT)):
            b = shapely.box(X0+i*GT, Z0+j*GT, min(X1, X0+(i+1)*GT), min(Z1, Z0+(j+1)*GT))
            q = tree.query(b)
            if not len(q): continue
            u = shapely.simplify(shapely.intersection(shapely.union_all(shapely.intersection(geo[q], b)), b), .06 if name in ('road', 'bed', 'ballast') else .35)
            V, I, n = [], [], 0
            for p in polys(shapely.make_valid(u)):
                if p.area < 3: continue
                rings = [np.asarray(p.exterior.coords)[:-1]]+[np.asarray(r.coords)[:-1] for r in p.interiors]
                v = np.concatenate(rings); t = earcut.triangulate_float64(v, np.cumsum([len(r) for r in rings]).astype(np.uint32))
                # Every triangle faces up (counter-clockwise seen from above, where z points down the screen).
                t = t.reshape(-1, 3); a, bb, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
                f = (bb[:, 0]-a[:, 0])*(c[:, 1]-a[:, 1])-(bb[:, 1]-a[:, 1])*(c[:, 0]-a[:, 0]) > 0
                t[f] = t[f][:, ::-1]
                V.append(v); I.append(t.ravel()+n); n += len(v)
            if n:
                ox, oz = X0+(i+.5)*GT, Z0+(j+.5)*GT
                out.append((round(ox, 1), round(oz, 1), np.round((np.concatenate(V)-[ox, oz])*10).astype('<i2').tobytes(), np.concatenate(I).astype('<u4').tobytes()))
    return name, out

def trees():
    """Tree crowns where they really stand: the city's 2024 canopy survey in Tel Aviv, crowns read from
    an open satellite canopy map elsewhere (scripts/canopy.py).
    Int16 triples: x and z in half metres, crown radius in centimetres."""
    rng = np.random.default_rng(7); area = []
    for f in sorted(glob.glob(C+'gis/t*.geojson')): area += [shapely.geometry.shape(x['geometry']) for x in json.load(open(f))['features'] if x['geometry']]
    area = polys(shapely.make_valid(proj(np.array(area)))); size = shapely.area(area); area, size = area[size > 7], size[size > 7]; pts = []
    one = size < 75; c = shapely.get_coordinates(shapely.point_on_surface(area[one])); pts.append(np.column_stack((c, np.sqrt(size[one]/math.pi))))
    for p, a in zip(area[~one], size[~one]):
        # A run of crowns grown together: fill it with trees of a usual size, as evenly as its shape allows.
        r = min(3.6, max(2.4, math.sqrt(a/math.pi)*.55)); x0, z0, x1, z1 = p.bounds; d = r*1.75
        q = np.array([(x+(j % 2)*d/2, z) for j, z in enumerate(np.arange(z0+r*.7, z1, d*.87)) for x in np.arange(x0+r*.7, x1, d)])
        if len(q):
            q = q+rng.uniform(-.25, .25, q.shape)*d; shapely.prepare(p); q = q[shapely.contains_xy(p, q)]
        if not len(q): q = shapely.get_coordinates(shapely.point_on_surface(p))
        pts.append(np.column_stack((q, rng.uniform(.8, 1.15, len(q))*r)))
    surveyed = shapely.union_all(shapely.buffer(shapely.points(np.concatenate(pts)[:, :2][::12]), 130)); shapely.prepare(surveyed)
    more = np.load(C+'gis/crowns.npy').astype(float); more = more[~shapely.contains_xy(surveyed, more[:, :2])]
    a = np.concatenate(pts+[more]); a = a[(a[:, 0] > X0) & (a[:, 0] < X1) & (a[:, 1] > Z0) & (a[:, 1] < Z1)]
    # No trunk stands in a road, a cutting or on the railway, and no crown reaches far enough over a lane to hide a bus.
    h = pickle.load(open(C+'osm/holes.pkl', 'rb')); busy = [p for g in pickle.load(open(C+'osm/roads.pkl', 'rb')) for p in polys(shapely.make_valid(g))]+[p for k in ('pit', 'hall', 'bed', 'heavy', 'raised') for p in polys(shapely.make_valid(h[k]))]
    pieces = np.array([shapely.intersection(p, shapely.box(x, z, x+300, z+300)) for p in busy if not p.is_empty for x in np.arange(p.bounds[0], p.bounds[2], 300) for z in np.arange(p.bounds[1], p.bounds[3], 300)]); pieces = pieces[~shapely.is_empty(pieces)]
    T = STRtree(pieces); i, dist = T.query_nearest(shapely.points(a[:, :2]), max_distance=8, return_distance=True, all_matches=False); room = np.full(len(a), 99.); room[i[0]] = dist
    a = a[room > .5]; room = room[room > .5]; a[:, 2] = np.minimum(a[:, 2], room+.7)
    # Nor inside a building.
    B = STRtree(outlines()); i, _ = B.query(shapely.points(a[:, :2]), predicate='within'); ok = np.ones(len(a), bool); ok[i] = False; a = a[ok & (a[:, 2] > 1.1)]
    np.round(a*[2, 2, 100]).astype('<i2').tofile(f'{OUT}/trees.bin')
    return len(a)

def outlines():
    b = open(OUT+'/buildings.bin', 'rb').read(); out = []
    for ox, oz, n, m, at in json.load(open(OUT+'/city.json'))['buildings']['tiles']:
        k = np.frombuffer(b, '<u2', n, at); p = np.frombuffer(b, '<i2', m*2, at+4*n).reshape(-1, 2)/10+[ox, oz]
        out += [shapely.Polygon(r) for r in np.split(p, np.cumsum(k)[:-1])]
    return shapely.make_valid(np.array(out))

def modelled():
    """Buildings that have their own model: their plain blocks, as [tile, number in tile], are left out."""
    L = json.load(open(os.path.join(OUT, '..', 'models', 'landmarks.json'))); want = np.array([p for l in L for p in l['replaces']]); at = [(t, i) for t, x in enumerate(json.load(open(OUT+'/city.json'))['buildings']['tiles']) for i in range(x[2])]
    o = outlines(); T = STRtree(o); hit = {int(j) for i, j in zip(*T.query(shapely.points(want), predicate='within'))}|{int(T.nearest(shapely.Point(p))) for p in want}
    return [at[i] for i in sorted(hit)]

def coast():
    """Shore points at the north and south edges, so the sea can run on past the baked area."""
    d, g = table('water', ['subtype']); sea = shapely.union_all(shapely.make_valid(g[np.array([s == 'ocean' for s in d['subtype']])]))
    out = []
    for z in (Z0+20, Z1-20):
        c = shapely.intersection(sea, shapely.LineString([(X0-4000, z), (X1, z)])); out.append(round(c.bounds[2]))
    return out

def names():
    d, g = table('segment', ['class', 'names'])
    by = collections.defaultdict(list); en = {}
    for c, nm, ge in zip(d['class'], d['names'], g):
        if c not in WIDTH or not nm or not nm.get('primary'): continue
        common = dict(nm.get('common') or [])
        # The map's main name is sometimes Arabic, a number, or two names joined; the Hebrew one wins.
        k = next((p.strip() for s in (common.get('he'), nm['primary']) if s for p in s.split(';') if any('א' <= ch <= 'ת' for ch in p)), None)
        if not k: continue
        m = ge.centroid
        by[(k, int(m.x//1800), int(m.y//1800))].append((c, ge))
        e = common.get('en')
        if e: en[k] = e.split(';')[0].strip()
    out = []
    for (k, _, _), v in by.items():
        ln = linemerge([x[1] for x in v]) if len(v) > 1 else v[0][1]
        ln = max(shapely.get_parts(ln), key=lambda q: q.length)
        if ln.length < 140: continue
        half = min(60, ln.length*.3); mid = ln.length/2
        p, a, b = ln.interpolate(mid), ln.interpolate(mid-half), ln.interpolate(mid+half)
        bend = p.distance(shapely.LineString([a, b]))
        if bend > 9 or not FRAME.contains(p): continue
        cls = min((list(WIDTH).index(x[0]) for x in v))
        out.append([k, en.get(k, ''), round(p.x), round(p.y), round(math.atan2(b.y-a.y, b.x-a.x), 3), cls, round(ln.length)])
    out.sort(key=lambda r: (r[5], -r[6]))
    json.dump(out, open(f'{OUT}/streets.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    return len(out)

def areas():
    """Neighborhood and town names, the way people say them."""
    d, g = table('division', ['subtype', 'names']); out, seen = [], {}
    for st, nm, p in zip(d['subtype'], d['names'], g):
        if st not in ('locality', 'macrohood', 'neighborhood') or not FRAME.contains(p): continue
        common = dict(nm.get('common') or []); he, en = common.get('he') or nm['primary'], common.get('en') or ''
        # Industrial zones, numbered plots and joined names say little to a rider.
        if not any('א' <= c <= 'ת' for c in he) or any(c in he for c in ',()/0123456789') or 'תעשי' in he or 'אזה"ת' in he or len(he) > 22: continue
        k = he.replace("'", '').replace('-', ' ').replace('קריית', 'קרית').replace('נווה', 'נוה').strip()
        if any(math.hypot(p.x-x, p.y-y) < 1500 for x, y in seen.get(k, [])): continue
        seen.setdefault(k, []).append((p.x, p.y)); out.append([he, en, round(p.x), round(p.y), 0 if st == 'locality' else 1])
    out.sort(key=lambda r: r[4]); json.dump(out, open(f'{OUT}/areas.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    return len(out)

def write(meta): json.dump(meta, open(f'{OUT}/city.json', 'w'), separators=(',', ':'))

if __name__ == '__main__':
    # Buildings come first: the street widths in net.py depend on them. The rest needs the streets.
    if 'buildings' in sys.argv: print('buildings', len(plans())); sys.exit()
    was = dict(buildings=buildings(clear(pickle.load(open(C+'osm/plans.pkl', 'rb'))))); write(was); print('buildings', was['buildings']['count'])
    with ProcessPoolExecutor(7) as ex:
        ar, nm, tr, co = ex.submit(areas), ex.submit(names), ex.submit(trees), ex.submit(coast)
        L = [ex.submit(layer, n) for n in ('road', 'bed', 'ballast', 'lot', 'court', 'turf', 'site', 'paving', 'park', 'sand', 'water')]
        blob, ground = bytearray(), {}
        for f in L:
            k, tiles = f.result(); ground[k] = []
            for ox, oz, v, i in tiles:
                ground[k].append([ox, oz, len(v)//4, len(i)//4, len(blob)]); blob += v+i
        open(f'{OUT}/ground.bin', 'wb').write(blob)
        write(dict(proj=dict(lon0=LON0, lat0=LAT0, kx=KX, kz=KZ), frame=[X0, Z0, X1, Z1], buildings=was['buildings'], ground=ground, groundSize=GT, coast=co.result(), modelled=modelled()))
        print('trees', tr.result(), 'areas', ar.result(), 'names', nm.result(), {k: sum(t[2] for t in v) for k, v in ground.items()}, len(blob)//1000, 'kB')
