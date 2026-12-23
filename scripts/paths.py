"""The exact path each vehicle drives: buses in their lane on the matched streets, trains on their own track.
Needs the street graph built by scripts/graph.sh."""
import json, math, os
import numpy as np, shapely, shapely.ops
from net import C, KX, KZ, LAT0, LON0, net, local

TURN = math.radians(30)
_actor = None
def actor():
    global _actor
    if _actor is None:
        import valhalla; _actor = valhalla.Actor(C+'osm/valhalla.json')
    return _actor

def decode(s):
    out, i, a, b = [], 0, 0, 0
    while i < len(s):
        v = []
        for _ in (0, 1):
            r = k = 0
            while True:
                c = ord(s[i])-63; i += 1; r |= (c & 31) << k; k += 5
                if c < 32: break
            v.append(~(r >> 1) if r & 1 else r >> 1)
        a += v[0]; b += v[1]; out.append(local(b/1e6, a/1e6))
    return np.array(out)

LOOSE = dict(ignore_construction=True, include_construction=True, ignore_access=True, ignore_restrictions=True, service_penalty=0)
def match(p):
    """Pieces of real street under a timetable line: [(points, way or None, forward)]. Where no street fits, the raw line stays."""
    best = None
    for costing, opt in (('bus', {}), ('bus', LOOSE), ('auto', dict(LOOSE, ignore_oneways=True))):
        q = dict(shape=[dict(lon=LON0+x/KX, lat=LAT0-z/KZ) for x, z in p], costing=costing, shape_match='map_snap', trace_options=dict(search_radius=45, gps_accuracy=6),
                 filters=dict(attributes=['edge.way_id', 'edge.begin_shape_index', 'edge.end_shape_index', 'edge.forward', 'matched.type', 'matched.edge_index', 'matched.distance_along_edge', 'shape'], action='include'))
        if opt: q['costing_options'] = {costing: opt}
        try: o = json.loads(actor().trace_attributes(json.dumps(q)))
        except Exception: continue
        lost = sum(m['type'] == 'unmatched' for m in o['matched_points']); sh = decode(o['shape'])
        jumps = sum(math.dist(sh[a['end_shape_index']], sh[b['begin_shape_index']]) > 2 for a, b in zip(o['edges'], o['edges'][1:]))
        extra = max(0, np.hypot(*np.diff(sh, axis=0).T).sum()/max(1, np.hypot(*np.diff(p, axis=0).T).sum())-1.02)*40
        score = lost+3*jumps+extra
        if best is None or score < best[0]-.5: best = (score, o, sh, lost, jumps)
        if score == 0: break
    if best is None: return [(p, None, True)], (len(p), 0)
    _, o, sh, lost, jumps = best; N = net(); E = o['edges']; M = o['matched_points']; out = []
    lens = [float(np.hypot(*np.diff(sh[e['begin_shape_index']:e['end_shape_index']+1], axis=0).T).sum()) for e in E]; begin = np.r_[0, np.cumsum(lens)]
    # Where along the matched path each timetable point fell.
    at = [begin[m['edge_index']]+m.get('distance_along_edge', 0)*lens[m['edge_index']] if m['type'] != 'unmatched' and m.get('edge_index', 1 << 40) < len(E) else None for m in M]
    ok = [i for i, v in enumerate(at) if v is not None]
    if len(ok) < 2: return [(p, None, True)], (len(p), 0)
    breaks = []       # stretches of path to swap for the published line: (path from, path to, points)
    if ok[0] > 0: breaks.append((0, at[ok[0]], p[:ok[0]+1]))
    joint = {round(begin[k+1], 3) for k in range(len(E)-1) if math.dist(sh[E[k]['end_shape_index']], sh[E[k+1]['begin_shape_index']]) > 2}
    for i, j in zip(ok, ok[1:]):
        raw = float(np.hypot(*np.diff(p[i:j+1], axis=0).T).sum()); went = at[j]-at[i]
        if any(at[i]-.01 <= g <= at[j]+.01 for g in joint) or went > raw*1.4+90 or j-i > 3 and abs(went-raw) > 60: breaks.append((at[i], at[j], p[i:j+1]))
    if ok[-1] < len(p)-1: breaks.append((at[ok[-1]], begin[-1], p[ok[-1]:]))
    k, s = 0, 0.
    def road(a, b):
        for e, l, r in zip(E, lens, begin):
            if r+l <= a+.05 or r >= b-.05 or l < .01: continue
            g = sh[e['begin_shape_index']:e['end_shape_index']+1]
            if r < a-.05 or r+l > b+.05: g = np.asarray(shapely.ops.substring(shapely.LineString(g), max(0, a-r), min(l, b-r)).coords)
            if len(g) > 1: out.append((g, N.by.get(e['way_id']), e.get('forward', True)))
    for a, b, g in breaks:
        road(s, a); s = max(s, b)
        if len(g) > 1: out.append((np.asarray(g), None, True))
    road(s, begin[-1])
    return out, (lost, jumps)

def offset(w, forward, left=False):
    """Distance right of the center line to the middle of the lane a bus uses."""
    if w is None: return 0.
    room = w.width-sum(w.park); lw = min(room/w.lanes, 4.6); start = -w.width/2+w.park[0]+(room-lw*w.lanes)/2
    if w.oneway or w.lanes == 1: own = range(0, w.lanes)
    elif forward: own = range(w.back, w.lanes)
    else: own = range(w.back-1, -1, -1)
    own = list(own)
    if not own: return 0.
    lane = own[0] if left else own[-1]
    if not left and forward and w.bus and w.bus[-1] in own: lane = w.bus[-1]
    c = start+(lane+.5)*lw
    return c if forward else -c

def line(c, d, y):
    """Shifts a gently bending run of points sideways by d, changing lanes gradually."""
    seg = np.diff(c, axis=0); l = np.hypot(*seg.T); ok = np.r_[True, l > .05]; c, d, y = c[ok], d[ok], y[ok]
    if len(c) < 2: return None
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]; n = max(2, int(s[-1]//3)+1); t = np.unique(np.r_[s, np.linspace(0, s[-1], n)])
    # The lane shift is averaged over some 30 m, as a driver would take it.
    grid = np.linspace(-20, s[-1]+20, max(8, int((s[-1]+40)//2))); step = grid[1]-grid[0]; k = max(1, int(26/step)); i = np.clip(np.searchsorted(s, np.clip(grid, 0, s[-1]), 'right')-1, 0, len(d)-1)
    v = d[i]; v = np.convolve(np.pad(v, k, 'edge'), np.ones(k)/k, 'same')[k:-k]; e = np.interp(t, grid, v)
    q = np.column_stack((np.interp(t, s, c[:, 0]), np.interp(t, s, c[:, 1])))
    u = np.diff(c, axis=0)/np.diff(s)[:, None]; a = np.clip(np.searchsorted(s, t, 'left')-1, 0, len(u)-1); b = np.clip(np.searchsorted(s, t, 'right')-1, 0, len(u)-1)
    m = u[a]+u[b]; m /= np.hypot(*m.T)[:, None]; k = 1/np.clip((m*u[a]).sum(1), .8, 1)
    return np.column_stack((q[:, 0]-m[:, 1]*e*k, q[:, 1]+m[:, 0]*e*k, np.interp(t, s, y)))

def corner(A, B):
    """Joins two runs at a turn: trims both back to where they cross, or carries them on until they do."""
    a, b = shapely.LineString(A[-14:, :2]), shapely.LineString(B[:14, :2]); x = a.intersection(b)
    if not x.is_empty:
        p = shapely.get_parts(x)[-1]; p = np.asarray(p.coords)[0]
        # Only the last and first few points take part: the route may have passed here before.
        return np.vstack([A[:-14], cut(A[-14:], p, True)]), np.vstack([cut(B[:14], p, False), B[14:]]), p
    u, v = A[-1, :2]-A[-2, :2], B[1, :2]-B[0, :2]; u /= np.hypot(*u); v /= np.hypot(*v); w = B[0, :2]-A[-1, :2]; k = u[0]*v[1]-u[1]*v[0]
    if abs(k) > .3:
        s, t = (w[0]*v[1]-w[1]*v[0])/k, (w[0]*u[1]-w[1]*u[0])/k
        if -1 < s < 30 and -30 < t < 1: return A, B, A[-1, :2]+u*s
    return A, B, None

def cut(P, p, head):
    g = shapely.LineString(P[:, :2]); s = g.project(shapely.Point(p)); r = np.r_[0, np.cumsum(np.hypot(*np.diff(P[:, :2], axis=0).T))]
    y = np.interp(s, r, P[:, 2]); q = np.array([[p[0], p[1], y]])
    return np.vstack([P[r < s-.2], q]) if head else np.vstack([q, P[r > s+.2]])

def bend(P, corners):
    """Replaces each corner by the curve a 12 m bus takes through it."""
    r = np.r_[0, np.cumsum(np.hypot(*np.diff(P[:, :2], axis=0).T))]; at = [r[i] for i in corners]; out, last = [], 0.
    f = lambda s: np.array([np.interp(s, r, P[:, j]) for j in range(3)])
    for n, (i, s) in enumerate(zip(corners, at)):
        u, v = f(max(0, s-3))-P[i], f(min(r[-1], s+3))-P[i]; c = float(np.clip(-(u[:2]@v[:2])/(np.hypot(*u[:2])*np.hypot(*v[:2])+1e-9), -1, 1)); th = math.acos(c); right = u[0]*v[1]-u[1]*v[0] < 0
        if th < .12: continue
        reach = min((10.5 if right else 14)*math.tan(min(th, 2.2)/2), 24, .5*(s-(at[n-1] if n else 0)) if n else s*.9, .5*(at[n+1]-s) if n+1 < len(at) else (r[-1]-s)*.9)
        if reach < .5: continue
        out.append(P[(r > last) & (r < s-reach)]) if last else out.append(P[r < s-reach])
        a, b = f(s-reach), f(s+reach); t = np.linspace(0, 1, max(4, int(reach*th/2)+3))[:, None]
        out.append((1-t)**2*a+2*t*(1-t)*P[i]+t*t*b); last = s+reach
    out.append(P[r > last] if last else P); return np.vstack(out)

def drive(pieces):
    """Lane path for matched street pieces, as rows of x, z, height."""
    N = net(); C_, D, L, Y, flat = [], [], [], [], []
    for q, w, fwd in pieces:
        y = None
        if w is not None and w.move is not None:
            # The street was moved off the tram's strip, and the bus with it.
            g, s = w.was; q = shapely.get_coordinates(shapely.segmentize(shapely.LineString(q), 6)); at = [g.project(shapely.Point(p)) for p in q]; q = q+np.column_stack([np.interp(at, s, w.move[:, k]) for k in (0, 1)])
        if w is not None and (w.h.max() > .05 or w.h.min() < -.05):
            # The slope follows the street, whose own points can be far apart on a straight stretch.
            q = shapely.get_coordinates(shapely.segmentize(shapely.LineString(q), 6)); g = w.line; y = np.interp([g.project(shapely.Point(p)) for p in q], w.s, w.h)
        if y is None: y = np.zeros(len(q))
        a, b = offset(w, fwd), offset(w, fwd, True)
        k = 1 if C_ else 0
        if C_: D[-1], L[-1] = a, b
        for p, h in zip(q[k:], y[k:]): C_.append(p); D.append(a); L.append(b); Y.append(h)
    c, d, l, y = np.array(C_), np.array(D), np.array(L), np.array(Y)
    keep = np.r_[True, np.hypot(*np.diff(c, axis=0).T) > .3]; c, d, l, y = c[keep], d[keep], l[keep], y[keep]
    if len(c) < 2: return None
    u = np.diff(c, axis=0); a = np.arctan2(u[:, 1], u[:, 0]); t = (np.diff(a)+math.pi) % (2*math.pi)-math.pi
    turns = [0]+[i+1 for i in np.flatnonzero(np.abs(t) > TURN)]+[len(c)-1]; s = np.r_[0, np.cumsum(np.hypot(*u.T))]
    # A driver turning left moves to the left lane first.
    for i in turns[1:-1]:
        if t[i-1] < -.7:
            m = (s < s[i]-.1) & (s > s[i]-45)
            for j in range(i-1, 0, -1):
                if not m[j] or j in turns: m[:j+1] = False; break
            d = np.where(m, l, d)
    runs = [r for r in (line(c[a:b+1], d[a:b+1].copy(), y[a:b+1]) for a, b in zip(turns, turns[1:])) if r is not None and len(r) > 1]
    P, corners = runs[0], []
    for R in runs[1:]:
        A, B, p = corner(P, R)
        if len(A) < 1 or len(B) < 1: A, B, p = P, R, None
        if p is not None:
            if np.hypot(*(A[-1, :2]-p)) > .05: A = np.vstack([A, [p[0], p[1], A[-1, 2]]])
            corners = [i for i in corners if i < len(A)-1]+[len(A)-1]; P = np.vstack([A, B[1:] if np.hypot(*(B[0, :2]-p)) < .05 else B])
        else: corners += [len(A)-1, len(A)]; P = np.vstack([A, B])
    return smooth(bend(P, corners))

def smooth(P, sigma=2.2, tol=.1):
    keep = np.r_[True, np.hypot(*np.diff(P[:, :2], axis=0).T) > .02]; P = P[keep]; r = np.r_[0, np.cumsum(np.hypot(*np.diff(P[:, :2], axis=0).T))]
    if r[-1] < 12: return P
    n = int(r[-1])+1; t = np.linspace(0, r[-1], n); Q = np.column_stack([np.interp(t, r, P[:, j]) for j in range(3)])
    k = np.exp(-.5*(np.arange(-7, 8)/sigma)**2); k /= k.sum(); E = np.vstack([2*Q[0]-Q[7:0:-1], Q, 2*Q[-1]-Q[-2:-9:-1]]); Q2 = np.column_stack([np.convolve(E[:, j], k, 'valid') for j in range(3)])
    Q2[0], Q2[-1] = Q[0], Q[-1]
    keep = kept(Q2[:, :2], tol) | kept(np.column_stack((np.arange(len(Q2)), Q2[:, 2])), .12)
    return Q2[keep]

def kept(P, tol):
    """Which points a simplified line keeps."""
    g = shapely.get_coordinates(shapely.simplify(shapely.linestrings(P), tol)); m = np.zeros(len(P), bool); j = 0
    for a in g:
        while j < len(P) and (P[j] != a).any(): j += 1
        if j < len(P): m[j] = True
    m[[0, -1]] = True; return m

def track(rel):
    """One direction of the light rail as rows of x, z, height, with where it runs in a tunnel and its stops."""
    N = net(); W = [N.by[i] for t, i, role in rel['members'] if t == 'w' and i in N.by and N.by[i].rail and 'platform' not in role]
    chain, tun = [], []
    for i, w in enumerate(W):
        ids, p, h = w.nodes, w.p, w.h
        if chain: flip = math.dist(chain[-1][:2], p[-1]) < math.dist(chain[-1][:2], p[0])
        else: flip = len(W) > 1 and ids[0] in (W[1].nodes[0], W[1].nodes[-1])
        if flip: p, h = p[::-1], h[::-1]
        if chain and math.dist(chain[-1][:2], p[0]) > 3: print('  gap', rel['id'], w.id, round(math.dist(chain[-1][:2], p[0]), 1))
        for q, y in zip(p[1 if chain else 0:], h[1 if chain else 0:]): chain.append((q[0], q[1], y)); tun.append(w.tunnel)
    P = np.array(chain); return P, np.array(tun), [moved(P, N.xy[i]) for t, i, role in rel['members'] if t == 'n' and i in N.xy and role.startswith('stop')]

# Bialik's two stop points are mapped 94 m west of the ministry's pin. The trains' own reports show them standing at the
# pin, so the station goes there: the middle of the platform on the pin, the train's front 36 m past it.
WRONG = [((2025, -1816), (2155.5, -1916.9)), ((2085, -1855), (2155.5, -1916.9))]
def moved(P, c):
    pin = next((b for a, b in WRONG if math.dist(a, c) < 15), None)
    if pin is None: return c
    ls = shapely.LineString(P[:, :2]); q = ls.interpolate(ls.project(shapely.Point(pin))+36); return q.x, q.y

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data')
def baked():
    """Every baked route with its path in metres: (row of routes.json, x z y)."""
    raw = np.fromfile(DATA+'/lines.bin', '<i2').reshape(3, -1)
    for r in json.load(open(DATA+'/routes.json')):
        a, n = r[6], r[7]; yield r, np.column_stack((r[11]+np.cumsum(raw[0, a:a+n].astype(int)), r[12]+np.cumsum(raw[1, a:a+n].astype(int)), raw[2, a:a+n]))/10

def place(c, step, front, back):
    """The same two-axle placement src/vehicles.ts uses, every `step` metres: positions and headings."""
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(c[:, :2], axis=0).T))]; at = np.arange(8, s[-1]-8, step); f = lambda q: np.column_stack([np.interp(q, s, c[:, k]) for k in range(3)])
    a, b = f(at+front), f(at-back); return (a+b)/2, np.arctan2(a[:, 1]-b[:, 1], a[:, 0]-b[:, 0])

def bus_places(frame, step=9):
    """Every spot a bus stands on along all routes, once: x, z, y, heading, route; and its four corners."""
    seen, pts = set(), []; shapely.prepare(frame)
    for r, c in baked():
        if r[1]: continue
        p, a = place(c, step, 3.4, 3.1)
        for q, h, on in zip(p, a, shapely.contains_xy(frame, p[:, 0], p[:, 1])):
            k = (round(q[0]/2), round(q[1]/2), round(h*4), round(q[2]))
            if on and k not in seen: seen.add(k); pts.append((*q, h, r[0]))
    pts = np.array(pts); ca, sa = np.cos(pts[:, 3]), np.sin(pts[:, 3])
    return pts, np.stack([np.column_stack((pts[:, 0]+ca*l-sa*w, pts[:, 1]+sa*l+ca*w)) for l, w in ((6, 1.275), (6, -1.275), (-6, -1.275), (-6, 1.275))], 1)
