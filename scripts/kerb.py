"""Where each bus stop stands: beside the lane its buses use, on the pavement and on the right floor, with a shelter where there is room.
Writes public/data/kerb.json: per stop [x, z, height, heading, 0 none | 1 pole | 2 shelter]. The published positions are often a few metres off."""
import json, math, os, pickle
import numpy as np, shapely
from shapely import STRtree
import net
from net import C, FRAME
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data')
R, S = json.load(open(D+'/routes.json')), json.load(open(D+'/stops.json')); col = np.fromfile(D+'/lines.bin', '<i2').astype(float).reshape(3, -1); best = {}
for r in R:
    if r[1]: continue
    a, n, st = r[6], r[7], r[8]; p = np.column_stack((r[11]+np.cumsum(col[0, a:a+n]), r[12]+np.cumsum(col[1, a:a+n])))/10; h = col[2, a:a+n]/10; s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    for k in range(0, len(st), 3):
        i, at = st[k], min(st[k+1], s[-1]); x, z = S[i][3:5]
        c = np.array([np.interp(at, s, p[:, 0]), np.interp(at, s, p[:, 1])]); j = min(max(int(np.searchsorted(s, at)), 1), n-1); e = min(n-1, j+1); b = max(0, j-2); u = p[e]-p[b]; u = u/(np.hypot(*u) or 1); off = math.dist(c, (x, z))
        if off < 25 and (i not in best or off < best[i][0]-.05): best[i] = (off, c, u, float(np.interp(at, s, h)))
road = np.array([p for g in pickle.load(open(C+'osm/roads.pkl', 'rb')) for p in shapely.get_parts(shapely.make_valid(g)) if p.geom_type == 'Polygon']); RT = STRtree(road)
wall = np.array([q for q in shapely.make_valid(np.array([shapely.Polygon(p) for p in net.buildings() if len(p) > 2]))]); BT = STRtree(wall); H = pickle.load(open(C+'osm/holes.pkl', 'rb')); pit = STRtree(np.array([p for p in shapely.get_parts(H['pit'])]))
rails = STRtree(np.array([w.line.buffer(1.9) for w in net.net().ways if w.rail and not w.tunnel])); out, n = [], [0, 0, 0]; taken = []
box = lambda c, u, L, W: shapely.Polygon([c+u*a*L/2+np.array([-u[1], u[0]])*b*W/2 for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))])
def free(g, y):
    if y < .6 and any(shapely.intersection(road[k], g).area > .15 for k in RT.query(g, predicate='intersects')): return False
    return y > .6 or not (len(BT.query(g, predicate='intersects')) or len(rails.query(g, predicate='intersects')) or len(pit.query(g, predicate='intersects')))
for i, q in enumerate(S):
    if i not in best: out.append([q[3], q[4], 0, 0, 0]); continue
    off, c, u, y = best[i]; v = np.array([-u[1], u[0]]); side = float(np.dot(np.array(q[3:5])-c, v)); pole = next((d for d in np.arange(2., 9., .25) if free(box(c+v*d, u, .5, .5), y)), None)
    kind = 0 if pole is None else 1; d = pole if pole is not None else min(6., max(2.4, side)); at = c+v*d
    if kind and y < .6:
        for e in (0, -5, 5, -9):
            g = box(c+v*(d+1.15)+u*e, u, 4.6, 1.7)
            if free(g, y) and not any(shapely.distance(g, t) < .5 for t in taken[-60:]): kind = 2; at = c+v*(d+1.15)+u*e; taken.append(g); break
    n[kind] += 1; out.append([round(float(at[0]), 1), round(float(at[1]), 1), round(y, 1) if abs(y) > .6 else 0, round(math.atan2(u[1], u[0]), 2), kind])
json.dump(out, open(D+'/kerb.json', 'w'), separators=(',', ':')); print('stops', len(out), 'without a kerb', n[0], 'poles', n[1], 'shelters', n[2])
