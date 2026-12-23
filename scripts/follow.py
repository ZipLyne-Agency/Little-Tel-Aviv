"""Follows a timetable line along the street network by itself, for the lines Valhalla could not place completely:
every 18 m the likeliest street position is chosen so that the whole drive makes sense. Where no street is mapped the line itself stays."""
import collections, functools, heapq, math
import numpy as np, shapely
from shapely import STRtree
from net import net

STEP = 18.
CLOSE = dict(reach=48., gap_cost=7., leave=10., far=140, most=14)
# Published lines are drawn roughly and some follow a junction that has since been rebuilt: the second try holds on to the streets of today.
HOLD = dict(reach=120., gap_cost=28., leave=35., far=520, most=26)
@functools.cache
def streets():
    out, a, b, way, fwd, wrong = collections.defaultdict(list), [], [], [], [], []
    for w in net().ways:
        if w.rail: continue
        for i in range(len(w.nodes)-1):
            l = float(w.s[i+1]-w.s[i])
            for f in (True, False):
                k = 1. if f or not w.oneway else 5. if w.kind not in ('motorway', 'motorway_link', 'trunk') else 0
                if not k: continue
                out[w.nodes[i if f else i+1]].append((w.nodes[i+1 if f else i], l, k, len(a)))
                a.append(w.p[i if f else i+1]); b.append(w.p[i+1 if f else i]); way.append((w, i)); fwd.append(f); wrong.append(k)
    a, b = np.array(a), np.array(b); return out, a, b, way, fwd, np.array(wrong), STRtree(shapely.linestrings(np.stack((a, b), 1)))

@functools.lru_cache(200000)
def near(n, far):
    """Everything reachable from a street corner within a distance: corner -> (cost, length, last stretch, corner before)."""
    out = streets()[0]; best, q = {}, [(0., 0., n, -1, None)]
    while q:
        c, l, m, e, prev = heapq.heappop(q)
        if m in best: continue
        best[m] = (c, l, e, prev)
        for x, d, k, i in out[m]:
            if l+d <= far and x not in best: heapq.heappush(q, (c+d*k, l+d, x, i, m))
    return best

def follow(p, reach, gap_cost, leave, far, most):
    """Pieces like paths.match gives, and how many metres kept the published line."""
    out, A, B, way, fwd, wrong, T = streets(); ls = shapely.LineString(p); n = max(2, int(ls.length/STEP)+1); at = np.linspace(0, ls.length, n)
    q = shapely.get_coordinates(shapely.line_interpolate_point(ls, at)); u = np.gradient(q, axis=0); u /= np.hypot(*u.T)[:, None]+1e-9; gap = at[1]
    i, j = T.query(shapely.points(q), predicate='dwithin', distance=reach); C = []
    for k in range(n):
        s = j[i == k]; v = B[s]-A[s]; l = np.hypot(*v.T); t = np.clip(((q[k]-A[s])*v).sum(1)/l**2, 0, 1); d = np.hypot(*(A[s]+v*t[:, None]-q[k]).T); c = (v@u[k])/l
        e = .5*(d/9)**2+3.5*(1-c); m = c > -.2; o = np.argsort(e[m])[:most]; C.append([(int(a), float(b), float(x), float(y)) for a, b, x, y in zip(s[m][o], t[m][o], l[m][o], e[m][o])]+[None])
    cost = [c[3]+(wrong[c[0]] > 1)*2 if c else gap_cost for c in C[0]]; back = []
    N = lambda e, first: (lambda w, i: w.nodes[i if fwd[e] == first else i+1])(*way[e])
    for k in range(1, n):
        new, bk = [], []; prev = C[k-1]
        known = [near(N(c[0], False), far) if c and cost[a] < 1e8 else None for a, c in enumerate(prev)]
        for c in C[k]:
            best, src = 1e9, None
            for a, b in enumerate(prev):
                if cost[a] >= 1e8: continue
                if c is None: x = 0 if b is None else leave
                elif b is None: x = leave
                elif b[0] == c[0] and c[1] >= b[1]-.02: x = abs((c[1]-b[1])*c[2]-gap)/7+(wrong[c[0]]-1)*gap/18
                else:
                    r = known[a].get(N(c[0], True))
                    if r is None: continue
                    rest, on = (1-b[1])*b[2], c[1]*c[2]; x = abs(rest+r[1]+on-gap)/7+(r[0]-r[1]+rest*(wrong[b[0]]-1)+on*(wrong[c[0]]-1))/18
                    if way[b[0]] == way[c[0]]: x += 12      # turning round on the spot
                if cost[a]+x < best: best, src = cost[a]+x, a
            new.append(best+(c[3] if c else gap_cost) if src is not None else 1e9); bk.append(src)
        cost = new; back.append(bk)
    k = int(np.argmin(cost)); path = [k]
    for bk in back[::-1]: k = bk[k]; path.append(k)
    path = [C[i][k] for i, k in enumerate(path[::-1])]
    # The drive as single stretches (edge, from, to) and gaps, then joined street by street.
    run, lost = [], 0.
    for i, (b, c) in enumerate(zip(path, path[1:])):
        if b is None or c is None:
            a0 = q[i] if b is None else A[b[0]]+(B[b[0]]-A[b[0]])*b[1]; a1 = q[i+1] if c is None else A[c[0]]+(B[c[0]]-A[c[0]])*c[1]
            run.append((None, a0, a1)); lost += gap; continue
        if b[0] == c[0] and c[1] >= b[1]-.02: run.append((b[0], b[1], max(b[1], c[1]))); continue
        r = near(N(b[0], False), far); m, via = N(c[0], True), []
        while r[m][3] is not None: via.append(r[m][2]); m = r[m][3]
        run += [(b[0], b[1], 1.)]+[(e, 0., 1.) for e in via[::-1]]+[(c[0], 0., c[1])]
    pieces = []
    for e, f, t in run:
        if e is None: w, g, z = None, True, [f, t]
        else: w, g, z = way[e][0], fwd[e], [A[e]+(B[e]-A[e])*f, A[e]+(B[e]-A[e])*t]
        if pieces and pieces[-1][1] is w and pieces[-1][2] == g and math.dist(pieces[-1][0][-1], z[0]) < .6: pieces[-1][0].append(z[1])
        else: pieces.append((z, w, g))
    out = []
    for z, w, g in pieces:
        z = np.array(z); z = z[np.r_[True, np.hypot(*np.diff(z, axis=0).T) > .02]]
        if len(z) > 1: out.append((z, w, g))
    return out, lost
