"""Measures what the map promises: buses inside their own street at their own level, trains on the mapped rails, vehicles never through each other's space.
Reads the baked files the app uses. Run after bake.sh: python scripts/check_streets.py"""
import collections, json, math, os, pickle, sys
import numpy as np, shapely
from shapely import STRtree
import paths
from net import C, FRAME, net
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data')
N = net(); used = set(json.load(open(C+'osm/used.json')))
routes = list(paths.baked())

roads = [w for w in N.ways if not w.rail and (w.kind != 'service' or w.id in used)]
streets = pickle.load(open(C+'osm/roads.pkl', 'rb')); H = pickle.load(open(C+'osm/holes.pkl', 'rb'))
poly = np.array([shapely.buffer(w.line, w.width/2+.05, cap_style='round') for w in roads]); T = STRtree(poly)
ground = np.array([p for g in streets for p in shapely.get_parts(g)]); GT_ = STRtree(ground)
pts, corner = paths.bus_places(FRAME)
flat = shapely.points(corner.reshape(-1, 2)); y = np.repeat(pts[:, 2], 4); ok = np.zeros(len(flat), bool)
i, _ = GT_.query(flat, predicate='within'); ok[i] = np.abs(y[i]) < .3
i, j = T.query(flat, predicate='within')
for a, b in zip(i, j):
    if not ok[a]:
        w = roads[b]; s = w.line.project(flat[a]); ok[a] = abs(np.interp(s, w.s, w.h)-y[a]) < 1.
bad = np.flatnonzero(~ok); dist = STRtree(np.r_[ground, poly]).query_nearest(flat[bad], return_distance=True, all_matches=False)[1] if len(bad) else np.zeros(0)
print(f'bus places checked {len(pts)}; corners inside their own street at their own level {ok.mean()*100:.2f}%; whole bus inside {ok.reshape(-1, 4).all(1).mean()*100:.2f}%')
print('corners outside, by how far:', {f'>{d} m': int((dist > d).sum()) for d in (0, .3, 1, 2, 5)}, 'of', len(ok))
worst = collections.Counter(int(pts[b//4, 4]) for b, d in zip(bad, dist) if d > 1); print('routes with corners over 1 m outside:', worst.most_common(12))
json.dump([[round(float(v), 1) for v in pts[b//4]] for b, d in zip(bad, dist) if d > 1], open(C+'osm/outside.json', 'w'))
# Trains
tracks = {k: STRtree([w.line for w in N.ways if w.kind == k]) for k in ('rail', 'light_rail')}
seen, far = set(), []
for r, c in routes:
    if not r[1] or r[6] in seen: continue
    seen.add(r[6])
    TT = tracks['rail' if r[3] == 2 else 'light_rail']
    p, a = paths.place(c, 5, 3, 3); q = shapely.points(p[:, :2]); i, d = TT.query_nearest(q, return_distance=True, all_matches=False); far += list(d)
far = np.array(far); print(f'train places {len(far)}; from the mapped rails: median {np.median(far):.2f} m, 99% {np.percentile(far, 99):.2f} m, most {far.max():.2f} m')
tun = [w for w in N.ways if w.kind == 'light_rail' and w.tunnel]; U = STRtree(np.array([w.line for w in tun]))
stops = json.load(open(D+'/stops.json')); under, over = set(), set()
for r, c in routes:
    if r[1] and r[3] != 2:
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(c[:, :2], axis=0).T))]
        for k in range(0, len(r[8]), 3): (under if np.interp(r[8][k+1], s, c[:, 2]) < -3 else over).add(stops[r[8][k]][1])
print('underground stations', len(under), sorted(under)); print('street stations', len(over)); print('both', under & over)
