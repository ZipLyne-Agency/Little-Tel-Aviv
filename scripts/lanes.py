"""Marks where each bus route has a second lane in its own direction, so a bus can pull out and pass another one.
Adds [from, to, from, to, ...] in metres to every row of routes.json. Run after bake_transit.py."""
import json
import numpy as np, shapely
from shapely import STRtree
import paths
from net import C, net

STEP, SIDE = 6, 3.05
def strips():
    """For each street and direction, the area its own lanes cover, with the height along it."""
    G, W, A = [], [], []
    for w in net().ways:
        if w.rail or w.line.length < 1: continue
        room = w.width-sum(w.park); lw = min(room/w.lanes, 4.6); a = -w.width/2+w.park[0]+(room-lw*w.lanes)/2
        for on in (True,) if w.oneway or w.lanes == 1 else (True, False):
            lo, hi = (0, w.lanes) if w.oneway or w.lanes == 1 else (w.back, w.lanes) if on else (0, w.back)
            if hi <= lo or w.lanes == 1: continue
            # offset_curve is positive to the left in a y-up frame, which is the right here, where z points south.
            l, r = (shapely.get_coordinates(shapely.offset_curve(w.line, a+k*lw)) for k in (lo, hi))
            if len(l) < 2 or len(r) < 2: continue
            G.append(shapely.buffer(shapely.make_valid(shapely.Polygon(np.vstack([l, r[::-1]]))), .35)); W.append(w); A.append(on)
    return np.array(G), W, A

if __name__ == '__main__':
    G, W, A = strips(); T = STRtree(G); rows, P, owner, where = [], [], [], []
    file = paths.DATA+'/routes.json'
    for n, (r, c) in enumerate(paths.baked()):
        rows.append(r[:13])
        if r[1]: continue
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(c[:, :2], axis=0).T))]; at = np.arange(8, s[-1]-8, STEP)
        q, a = paths.place(c, STEP, 3.4, 3.1); P.append(np.column_stack((q, a))); owner += [n]*len(q); where.append(at[:len(q)])
    P, owner, where = np.vstack(P), np.array(owner), np.concatenate(where)
    key, back = np.unique(np.round(P*[1, 1, 4, 12]).astype(int), axis=0, return_index=True, return_inverse=True)[1:]
    U = P[key]; ca, sa = np.cos(U[:, 3]), np.sin(U[:, 3]); x, z = U[:, 0]+sa*SIDE, U[:, 1]-ca*SIDE; good = np.ones(len(U), bool)
    for l, w in ((6, 1.2), (6, -1.2), (-6, -1.2), (-6, 1.2)):
        pt = shapely.points(x+ca*l-sa*w, z+sa*l+ca*w); i, j = T.query(pt, predicate='within'); ok = np.zeros(len(U), bool)
        for a, b in zip(i, j):
            if ok[a]: continue
            g = W[b]; s = g.line.project(pt[a]); e = shapely.get_coordinates(shapely.line_interpolate_point(g.line, [max(0, s-2), min(g.line.length, s+2)])); d = e[1]-e[0]; along = (d[0]*ca[a]+d[1]*sa[a])/(np.hypot(*d)+1e-9)*(1 if A[b] else -1)
            ok[a] = along > .85 and abs(np.interp(s, g.s, g.h)-U[a, 2]) < 1
        good &= ok
    free = good[back.ravel()]; total = 0
    for n, r in enumerate(rows):
        if r[1]: r.append([]); continue
        m = owner == n; f, t = free[m], where[m]; out = []
        for i in np.flatnonzero(np.diff(np.r_[0, f.astype(int), 0]) == 1):
            j = i
            while j+1 < len(f) and f[j+1]: j += 1
            if t[j]-t[i] >= 40: out += [round(float(t[i])), round(float(t[j]))]; total += t[j]-t[i]
        r.append(out)
    json.dump(rows, open(file, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f'places {len(P)}, with room to pass {free.mean()*100:.0f}%, in stretches {total/len(P)/STEP*100:.0f}%')
