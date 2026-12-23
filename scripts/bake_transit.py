"""Bakes routes, stops and the exact path of every route into public/data: the Ministry of Transport timetable says
where each line goes, the street network says which lane or track that is.
Run by scripts/bake.sh."""
import io, json, math, os, zipfile, collections
from concurrent.futures import ProcessPoolExecutor
import numpy as np, shapely, shapely.ops, pyarrow as pa, pyarrow.csv as pc, pyarrow.compute as F
import paths
from net import BOTH, net
from follow import CLOSE, HOLD, follow
Z = os.path.expanduser('~/Library/Caches/tlv-live/gtfs/israel-public-transportation.zip')
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data')
LON0, LAT0 = 34.79, 32.07
KX, KZ = 111320*math.cos(math.radians(LAT0)), 110900
W, S, E, N = 34.700, 31.985, 34.915, 32.135
X0, X1, Z0, Z1 = (W-LON0)*KX, (E-LON0)*KX, -(N-LAT0)*KZ, -(S-LAT0)*KZ
zf = zipfile.ZipFile(Z)
def rd(n, cols, types=None):
    b = zf.read(n+'.txt')
    if b[:3] == b'\xef\xbb\xbf': b = b[3:]
    t = {c: pa.string() for c in cols}; t.update(types or {})
    return pc.read_csv(io.BytesIO(b), convert_options=pc.ConvertOptions(include_columns=cols, column_types=t))
f64, i32 = pa.float64(), pa.int32()
st = rd('stops', ['stop_id', 'stop_code', 'stop_name', 'stop_lat', 'stop_lon'], dict(stop_lat=f64, stop_lon=f64)).to_pydict()
SX, SZ = (np.array(st['stop_lon'])-LON0)*KX, -(np.array(st['stop_lat'])-LAT0)*KZ
inside = (SX > X0) & (SX < X1) & (SZ > Z0) & (SZ < Z1)
sidx = {s: i for i, s in enumerate(st['stop_id'])}
routes = {r['route_id']: r for r in rd('routes', ['route_id', 'agency_id', 'route_short_name', 'route_long_name', 'route_type']).to_pylist() if r['route_type'] in ('0', '3', '715')}
T = rd('trips', ['route_id', 'trip_id', 'trip_headsign', 'shape_id', 'direction_id']).to_pydict()
# One pattern per route: its commonest shape, and a trip that runs it.
cnt, pick, head = collections.defaultdict(collections.Counter), {}, collections.defaultdict(collections.Counter)
for r, t, h, s in zip(T['route_id'], T['trip_id'], T['trip_headsign'], T['shape_id']):
    if r in routes and s: cnt[r][s] += 1; pick.setdefault((r, s), t); head[r][h] += 1
main = {r: c.most_common(1)[0][0] for r, c in cnt.items()}
trip = {pick[(r, s)]: r for r, s in main.items()}
ST = rd('stop_times', ['trip_id', 'arrival_time', 'stop_id', 'stop_sequence', 'shape_dist_traveled'], dict(stop_sequence=i32, shape_dist_traveled=f64))
ST = ST.filter(F.is_in(ST['trip_id'], pa.array(list(trip)))).to_pydict()
seq = collections.defaultdict(list)
for t, a, s, q, d in zip(*(ST[c] for c in ('trip_id', 'arrival_time', 'stop_id', 'stop_sequence', 'shape_dist_traveled'))):
    h, m, x = a.split(':'); seq[trip[t]].append((q, sidx[s], d or 0, int(h)*3600+int(m)*60+int(x)))
use = {r for r, q in seq.items() if sum(inside[x[1]] for x in q) >= 2}
shp = {main[r] for r in use}
SH = rd('shapes', ['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence'], dict(shape_pt_lat=f64, shape_pt_lon=f64, shape_pt_sequence=i32))
SH = SH.filter(F.is_in(SH['shape_id'], pa.array(list(shp)))).sort_by([('shape_id', 'ascending'), ('shape_pt_sequence', 'ascending')])
sid = np.array(SH['shape_id'].to_pylist()); xz = np.column_stack(((SH['shape_pt_lon'].to_numpy()-LON0)*KX, -(SH['shape_pt_lat'].to_numpy()-LAT0)*KZ))
cut = np.flatnonzero(np.r_[True, sid[1:] != sid[:-1], True]); line = {sid[a]: xz[a:b] for a, b in zip(cut, cut[1:])}
tr = rd('translations', ['trans_id', 'lang', 'translation']).to_pydict()
clean = lambda s: ' '.join(s.replace("''", '"').split())
en = {clean(k): clean(v) for k, l, v in zip(tr['trans_id'], tr['lang'], tr['translation']) if l == 'EN' and v}
english = lambda s: en.get(clean(s), '')
CITY = {'תל אביב יפו': 'Tel Aviv-Yafo', 'ת. מרכזית תל אביב': 'Tel Aviv Central Bus Station'}
def place(h):
    """'city_stop' headsign to ('stop, city', English); the city is left out when the stop already names it."""
    c, _, s = clean(h).partition('_')
    if not s: return c, english(c) or CITY.get(c, '')
    ce, se = CITY.get(c) or english(c), english(s)
    he = s if c in s else f'{s}, {c}'
    return he, (se if not ce or ce.split('-')[0] in se else f'{se}, {ce}') if se else ''
def bus(p):
    pieces, _ = paths.match(p); size = lambda g: float(np.hypot(*np.diff(g, axis=0).T).sum()); raw = sum(size(g) for g, w, _ in pieces if w is None)
    for way in (CLOSE, HOLD):
        if raw == 0: break
        again, left = follow(p, **way)
        if left < raw: pieces, raw = again, left
    q = paths.drive(pieces)
    ids = {(w.id, bool(fwd)) for _, w, fwd in pieces if w is not None}; bare = [g.round(1).tolist() for g, w, _ in pieces if w is None]
    return (np.column_stack((p, np.zeros(len(p)))), 1e9, ids, bare) if q is None else (q, raw, ids, bare)

def rails():
    out = []
    for r in net().rels:
        if r['tags'].get('route') == 'light_rail' and r['tags'].get('ref') in ('R1', 'R2', 'R3'):
            P, tunnel, stops = paths.track(r); out.append((P, tunnel, stops))
    return out

def rail(p, tracks):
    """The real track this timetable line runs on, in its own direction, cut to its first and last stop."""
    best = None
    q = shapely.line_interpolate_point(shapely.LineString(p), np.linspace(0, 1, 60), normalized=True)
    for P, tunnel, stops in tracks:
        ls = shapely.LineString(P[:, :2]); s = shapely.line_locate_point(ls, q)
        if s[-1] <= s[0]: continue
        d = float(shapely.distance(ls, q).max())
        if best is None or d < best[0]: best = (d, P, tunnel, stops, s[0], s[-1])
    d, P, tunnel, stops, a, b = best
    r = np.r_[0, np.cumsum(np.hypot(*np.diff(P[:, :2], axis=0).T))]; a, b = max(0, a-60), min(r[-1], b+60); m = (r >= a) & (r <= b); Q = paths.smooth(P[m], 1.5, .04)
    ls = shapely.LineString(Q[:, :2]); at = shapely.line_locate_point(ls, shapely.points(P[m][:, :2])); t = tunnel[m]; under = []
    for i in np.flatnonzero(np.diff(np.r_[0, t.astype(int), 0]) == 1):
        j = i
        while j+1 < len(t) and t[j+1]: j += 1
        if at[j]-at[i] > 60: under.append([round(float(at[i])), round(float(at[j]))])
    return Q, stops, under, d

def work(r):
    p = line.get(main[r]); q = sorted(seq[r])
    if p is None or len(p) < 2: return None
    L = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    near = np.flatnonzero((p[:, 0] > X0-300) & (p[:, 0] < X1+300) & (p[:, 1] > Z0-300) & (p[:, 1] < Z1+300))
    if not len(near) or near[-1]-near[0] < 1: return None
    a, b = near[0], near[-1]+1; p = p[a:b]; under, marks, note, ids, bare = [], [], 0., set(), []
    if routes[r]['route_type'] == '0': k, marks, under, note = rail(p, TRACKS)
    else: k, note, ids, bare = bus(p)
    ls = shapely.LineString(k[:, :2]); t0, stops, last = q[0][3], [], 0.
    whole = L[-1]/q[-1][2] if q[-1][2] else 1; stretch = ls.length/max(1, L[b-1]-L[a])
    for _, si, d, t in q:
        if not inside[si]: continue
        c = (SX[si], SZ[si])
        if marks:
            m = min(marks, key=lambda m: math.dist(m, c)); s = ls.project(shapely.Point(m if math.dist(m, c) < 90 else c))
        else:
            want = (d*whole-L[a])*stretch; lo, hi = max(last, want-350), min(ls.length, max(last+1, want+350))
            if hi <= lo: hi = min(ls.length, lo+50)
            s = lo+shapely.ops.substring(ls, lo, hi).project(shapely.Point(c)) if hi > lo else lo
        last = s; stops.append((si, round(float(s), 1), t-t0))
    return (r, k, stops, round(float(L[a])), under, float(note), abs(stretch-1), ids, bare) if len(stops) >= 2 else None

TRACKS = rails()
if __name__ == '__main__':
    import multiprocessing as mp
    pts, meta, kept, n, odd, used, unmapped = [], [], {}, 0, [], set(), []
    order = sorted(use, key=int)
    with ProcessPoolExecutor(6, mp_context=mp.get_context('fork')) as ex: done = list(ex.map(work, order, chunksize=16))
    for x in done:
        if x is None: continue
        r, k, stops, clip, under, note, stretch, ids, bare = x; used |= ids; unmapped += bare; R = routes[r]; h = head[r].most_common(1)[0][0]; end = max(seq[r])[1]; israil = R['route_type'] == '0'
        he, eng = place(st['stop_name'][end] if israil or not h else h)
        if israil or note > 60 or stretch > .03: odd.append((r, R['route_short_name'], round(note, 1), round(stretch, 3)))
        # Decimetres: the first point whole, the rest as steps from the one before.
        q = np.round(k*10).astype(int); step = np.diff(q[:, :2], axis=0)
        pos = np.column_stack((np.vstack([[0, 0], step]), q[:, 2])); assert np.abs(pos).max() < 32767
        pts.append(pos.astype('<i2'))
        meta.append([int(r), int(israil), R['route_short_name'], int(R['agency_id']), he, eng, n, len(pos), [v for si, s, t in stops for v in (kept.setdefault(si, len(kept)), s, t)], clip, under, int(q[0, 0]), int(q[0, 1])]); n += len(pos)
    np.concatenate(pts).T.astype('<i2').tofile(f'{OUT}/lines.bin')   # column by column: packs a third smaller
    json.dump(meta, open(f'{OUT}/routes.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump([[st['stop_code'][i], clean(st['stop_name'][i]), english(st['stop_name'][i]), round(float(SX[i]), 1), round(float(SZ[i]), 1)] for i in kept], open(f'{OUT}/stops.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(sorted({i for i, _ in used}), open(paths.C+'osm/used.json', 'w')); json.dump(unmapped, open(paths.C+'osm/unmapped.json', 'w'))
    both = {i for i, on in used if not on and (i, True) in used and (net().by[i].oneway or i in BOTH)}; print('one-way streets with buses in both directions', len(both), 'new', len(both-BOTH)); json.dump(sorted(both | BOTH), open(paths.C+'osm/both.json', 'w'))
    print('light rail', [(m[0], m[2], m[4], m[10], len(m[8])//3) for m in meta if m[1]])
    print('routes', len(meta), 'points', n, 'stops', len(kept), 'without English', sum(not m[5] for m in meta)); print('not fully on mapped streets', len(odd)); json.dump([[*map(str, o[:2]), float(o[2]), float(o[3])] for o in odd], open(os.path.expanduser('~/Library/Caches/tlv-live/osm/odd.json'), 'w'))
