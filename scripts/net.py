"""The street and rail network as it stands: how wide each street is, its lanes, and how high it runs.
Everything that draws a street or moves a vehicle reads it from here, so they always agree.
Local metres: x east, z south. Positive heights are bridges, negative ones cuttings and tunnels."""
import collections, functools, heapq, json, math, os, pickle
import numpy as np, shapely
from shapely import STRtree

C = os.path.expanduser('~/Library/Caches/tlv-live/')
LON0, LAT0 = 34.79, 32.07
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110900
W, S, E, N = 34.700, 31.985, 34.915, 32.135
X0, X1, Z0, Z1 = (W-LON0)*KX, (E-LON0)*KX, -(N-LAT0)*KZ, -(S-LAT0)*KZ
FRAME = shapely.box(X0, Z0, X1, Z1)
local = lambda lon, lat: ((lon-LON0)*KX, -(lat-LAT0)*KZ)

# Lanes and lane width where the map does not say: (one-way lanes, two-way lanes, lane width).
KIND = dict(motorway=(3, 4, 3.6), trunk=(3, 4, 3.4), primary=(3, 4, 3.15), secondary=(2, 2, 3.15), tertiary=(1, 2, 3.2), unclassified=(1, 2, 3.0), residential=(1, 2, 2.9),
            living_street=(1, 2, 2.6), busway=(1, 2, 3.4), service=(1, 2, 2.6), motorway_link=(1, 2, 3.9), trunk_link=(1, 2, 3.8), primary_link=(1, 2, 3.7), secondary_link=(1, 2, 3.6), tertiary_link=(1, 2, 3.6))
MAJOR = {'motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'busway'}
CLEAR = 5.6          # from one road surface to the next one over it
CUT, TUBE, DEEP = 6.2, 4.6, 7.5 # how deep the Ayalon corridor, the Red Line's tunnel mouths and its tunnel are drawn (the real tunnel is far deeper)
STEP = 12.
FLOOR = {'6': 7.8, '7': 13.4}   # the bus floors of the Central Bus Station, at the scale the buildings are drawn

def buildings():
    """Every building outline, as bake_city.py settled them before any was cut back from a street."""
    return [np.asarray(q.exterior.coords)[:-1] for q, _ in pickle.load(open(C+'osm/plans.pkl', 'rb'))]

def number(v, d=None):
    try: return float(str(v).split(';')[0].split()[0])
    except (ValueError, IndexError): return d

class Way:
    """A street or track between two ends, with a height at every point."""
    __slots__ = 'id tags kind rail nodes p s level bridge tunnel oneway lanes back lane park width bus h was move'.split()
    @property
    def line(self): return shapely.LineString(self.p)

def profile(w):
    """Lanes, lane width, parking strips and the full width from curb to curb."""
    t, k = w.tags, w.kind
    one, two, lw = KIND.get(k, KIND['residential'])
    w.oneway = t.get('oneway') in ('yes', '1', 'true', '-1') or t.get('junction') in ('roundabout', 'circular') or (k in ('motorway', 'motorway_link') and t.get('oneway') != 'no')
    n = number(t.get('lanes')); w.lanes = max(1, int(n)) if n else one if w.oneway else two
    b = number(t.get('lanes:backward')); w.back = 0 if w.oneway else int(b) if b else max(1, w.lanes//2)
    if not w.oneway and w.lanes == 1: lw = max(lw, 4.4)      # one shared lane
    if w.oneway and w.lanes == 1 and k in ('tertiary', 'secondary', 'primary', 'trunk'): lw = 3.8
    side = lambda s: t.get(f'parking:{s}', t.get('parking:both'))
    lane = lambda s: t.get(f'parking:{s}:orientation', t.get('parking:both:orientation', 'parallel'))
    w.park = [0., 0.]
    for i, s in enumerate(('left', 'right')):
        v = side(s)
        if v in ('lane', 'yes', 'on_kerb', 'half_on_kerb', 'street_side'): w.park[i] = {'perpendicular': 4.6, 'diagonal': 4.}.get(lane(s), 2.1)
        elif v is None and k in ('residential', 'unclassified', 'living_street') and (i == 1 or not w.oneway or n is None): w.park[i] = 2.0
        elif v is None and k == 'tertiary' and w.lanes <= 2: w.park[i] = 1.0 if w.oneway else 0.9
    if w.id in BOTH: w.oneway, w.lanes, w.back, lw = False, max(2, w.lanes), 1, min(lw, 3.2)
    w.lane = lw
    w.width = number(t.get('width')) or w.lanes*lw+sum(w.park)+(1.0 if k in MAJOR else .4)
    # Which lanes are for buses, counted from the left in the direction of the way.
    v = t.get('psv:lanes') or t.get('bus:lanes'); w.bus = [i for i, x in enumerate(v.split('|')) if x == 'designated'] if v else []
    if not w.bus and (number(t.get('lanes:psv')) or number(t.get('lanes:bus'))): w.bus = [w.lanes-1]

def both():
    """Streets the map calls one-way although bus lines run along them in both directions; bake_transit.py finds them."""
    try: return set(json.load(open(C+'osm/both.json')))
    except FileNotFoundError: return set()

def fit(w):
    """Keeps parked cars out of the way: moving traffic gets its lanes first, parking what is left."""
    if w.rail: return
    if not w.oneway and w.lanes == 1 and w.width >= 5.2: w.lanes = 2
    if not w.oneway: w.back = min(w.back, max(1, w.lanes-1))
    spare = max(0., w.width-w.lanes*(2.95 if not w.oneway else 2.7))
    if sum(w.park) > spare:
        l, r = w.park
        if l and r and spare >= 3.8: w.park = [l*spare/(l+r), r*spare/(l+r)]
        elif spare >= 1.8: w.park = [0., min(spare, r)] if r else [min(spare, l), 0.]
        else: w.park = [0., 0.]

def densify(ids, p, fresh):
    out, q = [ids[0]], [p[0]]
    for a, b, i in zip(p, p[1:], ids[1:]):
        n = int(math.dist(a, b)//STEP)
        for j in range(1, n+1):
            f = j/(n+1); out.append(next(fresh)); q.append((a[0]+(b[0]-a[0])*f, a[1]+(b[1]-a[1])*f))
        out.append(i); q.append(b)
    return out, q

BOTH = both()
class Net:
    def __init__(self):
        D = pickle.load(open(C+'osm/net.pkl', 'rb'))
        self.raw, self.tags, self.rels = D, D['tags'], D['rels']
        xy = {i: local(*c) for i, c in D['nodes'].items()}; self.xy = xy
        fresh = iter(range(-1, -10**9, -1)); self.ways = []
        for r in D['ways']:
            t = r['tags']; k = t.get('highway'); rail = t.get('railway') in ('rail', 'light_rail')
            if not rail and k not in KIND: continue
            if t.get('service') == 'parking_aisle' or t.get('area') == 'yes': continue
            if t.get('indoor') == 'yes' or t.get('covered') == 'yes' and k == 'service': continue
            w = Way(); w.id, w.tags, w.rail, w.kind = r['id'], t, rail, t['railway'] if rail else k
            ids = r['nodes']; q = [xy[i] for i in ids]; keep = [0]+[i for i in range(1, len(ids)) if q[i] != q[i-1]]
            if len(keep) < 2: continue
            w.nodes, p = densify([ids[i] for i in keep], [q[i] for i in keep], fresh)
            w.p = np.array(p); w.s = np.r_[0, np.cumsum(np.hypot(*np.diff(w.p, axis=0).T))]
            w.level = int(number(t.get('layer'), 0)); w.tunnel = t.get('tunnel') not in (None, 'no', 'building_passage', 'covered'); w.bridge = t.get('bridge') not in (None, 'no')
            if w.bridge and w.level < 1: w.level = 1
            if w.tunnel and w.level > -1: w.level = -1
            if rail: w.oneway, w.lanes, w.back, w.lane, w.park, w.bus, w.width = False, 1, 0, 3.4, [0, 0], [], 3.4
            else: profile(w)
            self.ways.append(w)
        self.by = {w.id: w for w in self.ways}
        self.part(); self.city_bus_lanes(); self.squeeze(); self.beside_tracks(); self.heights()

    def part(self):
        """Where the Kiryat Arye branch leaves the main tunnel the map draws both directions through one point, and by the depot two trams could not pass. Each track moves to its own right, as trams run here."""
        pairs = [(1200678403, 1200678404, 5.4), (890760923, 668051162, 5.4), (668035198, 668034918, 5.4), (1200678408, 1200678407, 3.4), (1130577052, 1130577053, 3.4), (655264414, 668051164, 3.4)]; move = {}
        for a, b, wide in pairs:
            for w, o in ((a, b), (b, a)):
                w, o = self.by.get(w), self.by.get(o)
                if w is None or o is None: continue
                at = np.arange(0, w.s[-1]+2, 4.); q = shapely.line_interpolate_point(w.line, at); d = np.clip((wide-shapely.distance(q, o.line))/2, 0, None)
                g = np.exp(-(np.arange(-15, 16)*4/18.)**2/2); d = np.maximum(d, np.convolve(np.pad(d, 15, 'edge'), g/g.sum(), 'valid')); u = np.gradient(w.p, axis=0); u /= np.hypot(*u.T)[:, None]
                move[w.id] = np.interp(w.s, at, d)[:, None]*np.column_stack((-u[:, 1], u[:, 0]))
        ends = collections.defaultdict(list)
        for i, m in move.items():
            for k in (0, -1): ends[self.by[i].nodes[k]].append(m[k])
        for w in self.ways:
            if not w.rail or w.id not in move and w.nodes[0] not in ends and w.nodes[-1] not in ends: continue
            m = move.get(w.id, np.zeros((len(w.p), 2)))
            for k in (0, -1):
                if w.nodes[k] in ends: m = m+(np.mean(ends[w.nodes[k]], axis=0)-m[k])*np.exp(-np.abs(w.s-w.s[k])/15)[:, None]
            w.p = w.p+m; w.s = np.r_[0, np.cumsum(np.hypot(*np.diff(w.p, axis=0).T))]

    def city_bus_lanes(self):
        """The city's own list of bus lanes marks the right-hand lane of the streets it runs along."""
        f = C+'gis/nataz.json'
        if not os.path.exists(f): return
        G = [shapely.geometry.shape(x['geometry']) for x in json.load(open(f))['features'] if x['geometry'] and x['properties'].get('type_of_nataz') in ('ימני', None)]
        G = [shapely.transform(g, lambda p: np.column_stack(((p[:, 0]-LON0)*KX, -(p[:, 1]-LAT0)*KZ))) for g in G]
        parts = [q for g in G for q in shapely.get_parts(shapely.segmentize(g, 25))]
        segs = np.array([shapely.LineString(c) for q in parts for c in zip(q.coords, q.coords[1:])]); T = STRtree(segs)
        for w in self.ways:
            if w.rail or w.bus or w.lanes < 2 or not w.oneway or w.kind.endswith('_link') or w.kind in ('residential', 'service'): continue
            hit = 0
            for a, b in zip(w.p, w.p[1:]):
                m = shapely.Point((a+b)/2)
                for i in T.query(m, predicate='dwithin', distance=9):
                    c = np.asarray(segs[i].coords); u, v = b-a, c[-1]-c[0]
                    if abs(u@v)/(np.hypot(*u)*np.hypot(*v)+1e-9) > .96: hit += math.dist(a, b); break
            if hit > .6*w.s[-1]: w.bus = [w.lanes-1]

    def squeeze(self):
        """No street is drawn wider than the space between the buildings along it."""
        rings = [r for r in buildings() if len(r) > 2]
        T = STRtree(shapely.linearrings(np.concatenate([np.r_[r, r[:1]] for r in rings]), indices=np.repeat(np.arange(len(rings)), [len(r)+1 for r in rings])))
        for w in self.ways:
            if w.rail or w.tunnel or w.bridge or w.kind in ('motorway', 'trunk'): continue
            m = (w.p[1:]+w.p[:-1])/2; i, d = T.query_nearest(shapely.points(m), max_distance=16, return_distance=True, all_matches=False)
            if len(d) < 1: continue
            room = 2*(np.percentile(d, 15)-1.1) if len(d) > .5*len(m) else 99
            if room < w.width and room > 3: w.width = max(room, w.lanes*2.6 if w.kind != 'service' else 2.6)
        for w in self.ways: fit(w)
        # The two halves of a divided street: nobody parks along the median, and where the halves touch nobody parks at all, so the two directions keep apart.
        one = [w for w in self.ways if w.oneway and sum(w.park) and w.line.length > 15]; rest = [w for w in self.ways if w.oneway and not w.rail and w.line.length > 15]; T = STRtree(np.array([w.line for w in rest]))
        for w in one:
            shut = [0, 0]; touch = 0
            for f in (.15, .5, .85):
                m = w.line.interpolate(f, True); a, e = w.line.interpolate(max(0, w.line.length*f-3)), w.line.interpolate(w.line.length*f+3); u = (e.x-a.x, e.y-a.y); seen = [False, False]; close = False
                for i in T.query(m, predicate='dwithin', distance=24):
                    o = rest[i]; s = o.line.project(m); q, b, c = o.line.interpolate(s), o.line.interpolate(max(0, s-3)), o.line.interpolate(s+3); v = (c.x-b.x, c.y-b.y); side = (q.x-m.x)*-u[1]+(q.y-m.y)*u[0]
                    if o is w or (u[0]*v[0]+u[1]*v[1])/(math.hypot(*u)*math.hypot(*v)+1e-9) > -.95 or o.line.distance(m) > 9 and (o.kind != w.kind or abs(side) < .9*math.hypot(*u)*o.line.distance(m)): continue
                    seen[side > 0] = True; close |= o.line.distance(m) < (w.width+o.width)/2-.3
                shut[0] += seen[0]; shut[1] += seen[1]; touch += close
            w.park = [0., 0.] if touch > 1 and sum(w.park) else [0. if shut[k] > 1 else w.park[k] for k in (0, 1)]

    def beside_tracks(self):
        """The trams have their own strip. A street drawn over it gives up parking and spare width on that side, and moves over for the rest."""
        rails = [w for w in self.ways if w.kind == 'light_rail' and not w.tunnel and 'service' not in w.tags]; T = STRtree(np.array([w.line for w in rails])); push = {}
        for w in self.ways: w.was = w.move = None
        def need(w):
            out = []
            for p, u in zip(w.p, np.gradient(w.p, axis=0)):
                m = shapely.Point(p); j = T.query_nearest(m, max_distance=14)
                if not len(j): out.append((0., 0., 0.)); continue
                r = rails[j[0]].line; s = r.project(m); a, b, q = r.interpolate(max(0, s-3)), r.interpolate(s+3), r.interpolate(s); v = np.array([b.x-a.x, b.y-a.y]); d = r.distance(m)
                n = w.width/2+1.75-d if abs(u@v)/(np.hypot(*u)*np.hypot(*v)+1e-9) > .94 and d > .5 else 0.
                out.append((max(0., n), (p[0]-q.x)/max(d, .5), (p[1]-q.y)/max(d, .5)))
            return np.array(out)
        for w in self.ways:
            if w.rail or w.tunnel or w.bridge or w.kind == 'service' or any(w.line.intersects(rails[i].line) for i in T.query(w.line)): continue
            n = need(w); hit = n[:, 0] > .2
            if hit.sum() < 3 and not (hit.any() and hit.all()): continue
            k = int(np.argmax(n[:, 0])); u = np.gradient(w.p, axis=0)[k]; side = 1 if n[k, 1]*-u[1]+n[k, 2]*u[0] < 0 else 0      # which side the tracks are on: left 0, right 1
            w.width -= w.park[side]; w.park[side] = 0.; w.width = max(min(w.width, w.lanes*3.1+sum(w.park)+.4), w.width-2*max(0., need(w)[:, 0].max()))
            for i, (d, x, z) in zip(w.nodes, need(w)):
                if d > push.get(i, (0,))[0]: push[i] = (d, x, z)
        # The rest of the street follows gradually, and a crossing stays where the rails are.
        adj = collections.defaultdict(list); fixed = set()
        for w in self.ways:
            if w.rail or w.bridge or w.tunnel: fixed.update(w.nodes)
            if not w.rail:
                for a, b, l in zip(w.nodes, w.nodes[1:], np.diff(w.s)): adj[a].append((b, l)); adj[b].append((a, l))
        room = {n: 0. for n in fixed if n in adj}; q = [(0., n) for n in room]; heapq.heapify(q)
        while q:
            d, n = heapq.heappop(q)
            if d > room[n]: continue
            for m, l in adj[n]:
                if d+l < min(60, room.get(m, 1e9)): room[m] = d+l; heapq.heappush(q, (d+l, m))
        q = [(-d, n, x, z) for n, (d, x, z) in push.items()]; heapq.heapify(q); best = {}
        while q:
            d, n, x, z = heapq.heappop(q); d = -d
            if n in best: continue
            best[n] = (min(d, room.get(n, 99)*.12), x, z)
            for m, l in adj[n]:
                if m not in best and d-l*.06 > .05: heapq.heappush(q, (-(d-l*.06), m, x, z))
        n = 0
        for w in self.ways:
            if w.rail or not any(i in best for i in w.nodes): continue
            w.move = np.array([(best[i][0]*best[i][1], best[i][0]*best[i][2]) if i in best else (0., 0.) for i in w.nodes]); w.was = (w.line, w.s); w.p = w.p+w.move; w.s = np.r_[0, np.cumsum(np.hypot(*np.diff(w.p, axis=0).T))]; n += 1
            for i, p in zip(w.nodes, w.p):
                if i in self.xy: self.xy[i] = (float(p[0]), float(p[1]))
        self.moved = n

    # ---- heights ----
    def heights(self):
        self.y = collections.defaultdict(float); road = self.ways
        self.adj = collections.defaultdict(list)
        for w in road:
            for a, b, l in zip(w.nodes, w.nodes[1:], np.diff(w.s)): self.adj[a].append((b, l, w)); self.adj[b].append((a, l, w))
        lines = np.array([w.line for w in road]); T = STRtree(lines)
        a, b = T.query(lines, predicate='crosses'); m = a < b; self.over = []
        for i, j in zip(a[m], b[m]):
            u, v = road[i], road[j]
            if 'service' in (u.kind, v.kind) and not (u.kind == 'service' and u.bridge): continue
            if u.level == v.level:
                if u.bridge == v.bridge: continue
                if v.bridge: u, v = v, u
            elif u.level < v.level: u, v = v, u
            for p in shapely.get_parts(shapely.intersection(u.line, v.line)):
                if p.geom_type == 'Point': self.over.append((u, v, (p.x, p.y)))
        fall = self.corridor()
        tube = {n for w in road if w.tunnel and w.kind == 'light_rail' for n in w.nodes}
        away = {n: 0. for n in tube if any(w.kind == 'light_rail' and not w.tunnel for _, _, w in self.adj[n])}; q = [(0., n) for n in away]
        while q:
            d, n = heapq.heappop(q)
            if d > away[n]: continue
            for m, l, w in self.adj[n]:
                if m in tube and w.tunnel and w.kind == 'light_rail' and d+l < away.get(m, 1e9): away[m] = d+l; heapq.heappush(q, (d+l, m))
        for n in tube: fall[n] = -min(DEEP, TUBE+away.get(n, 1e9)*.06)
        self.spread(fall, .065, down=True)
        for w in road:
            if w.tunnel and not w.rail and w.kind not in ('service', 'residential'): self.underpass(w)
        self.dive()
        # Bridges from the lowest up: each clears what runs beneath it, and the streets that lead to it climb.
        for level in range(0, 5):
            rise = {}
            for u, v, p in self.over:
                if u.level != level or not (u.bridge or level > 0): continue
                need = self.at(v, p)+(CLEAR if not v.rail else CLEAR+.6)
                if need > .3:
                    for n in u.nodes: rise[n] = max(rise.get(n, 0), need)
            self.spread({n: h for n, h in rise.items() if h > self.y[n]}, .07)
        self.floors()
        for _ in range(8):
            if not self.knit(): break
        for w in road: w.h = np.array([self.y[n] for n in w.nodes])

    def floors(self):
        """The Central Bus Station: buses use its sixth and seventh floors, up on the building, and long ramps lead there."""
        on, near = {}, np.array([-985., 1589.])
        for w in self.ways:
            if w.rail or w.kind != 'service' or np.hypot(*(w.p-near).T).min() > 330: continue
            f = FLOOR.get(w.tags.get('level')) if w.tags.get('level') != '2' else None
            if f:
                w.bridge = True
                for n in w.nodes: on[n] = max(on.get(n, 0), f)
        # The inner ramp climbs from the street on the west side to the sixth floor.
        ramp = [w for i in (230605313, 230627329) for w in self.ways if w.id == i]; far = sum(w.s[-1] for w in ramp); at = 0
        for w in ramp:
            w.bridge = True
            for n, s in zip(w.nodes, w.s): on.setdefault(n, FLOOR['6']*(at+s)/far)
            at += w.s[-1]
        self.spread({n: h for n, h in on.items() if h > self.y[n]}, .075)

    def knit(self):
        """Where two carriageways merge they share one surface, so they stand at one height as far as their lanes overlap."""
        P, W, U, I = [], [], [], []
        for k, w in enumerate(self.ways):
            if w.rail or w.kind == 'service' or w.tunnel: continue
            g = np.gradient(w.p, axis=0); g /= np.hypot(*g.T)[:, None]+1e-9; P.append(w.p); U.append(g); W += [k]*len(w.p); I += w.nodes
        P, U, W = np.vstack(P), np.vstack(U), np.array(W); y = np.array([self.y[n] for n in I]); half = np.array([w.width/2 for w in self.ways]); T = STRtree(shapely.points(P))
        hot = np.flatnonzero(y > .3); a, b = T.query(shapely.points(P[hot]), predicate='dwithin', distance=14); a = hot[a]
        d = np.hypot(*(P[a]-P[b]).T); side = np.abs((P[a]-P[b])[:, 0]*-U[a][:, 1]+(P[a]-P[b])[:, 1]*U[a][:, 0])
        gap = np.abs(y[a]-y[b]); m = (W[a] != W[b]) & (np.abs((U[a]*U[b]).sum(1)) > .93) & (side < half[W[a]]+half[W[b]]-.4) & (np.sqrt(np.maximum(d*d-side*side, 0)) < 7) & (gap > .25) & (np.abs(y[a]) > np.abs(y[b]))
        apart = {(id(u), id(v)) for u, v, _ in self.over}; up, down = {}, {}
        for i, j in zip(a[m], b[m]):
            u, v = self.ways[W[i]], self.ways[W[j]]
            if (id(u), id(v)) in apart or (id(v), id(u)) in apart or not self.joined(I[i], I[j]): continue
            q = up if y[i] > 0 else down; n = I[j]; q[n] = max(q.get(n, 0), abs(y[i])-.02)
        if up: self.spread({n: h for n, h in up.items() if h > self.y[n]}, .07)
        if down: self.spread({n: -h for n, h in down.items() if -h < self.y[n]}, .065, down=True)
        return len(up)+len(down)

    def joined(self, a, b, far=260):
        """Whether two points are on streets that meet close by."""
        q, seen = [(0., a)], set()
        while q:
            d, n = heapq.heappop(q)
            if n == b: return True
            if n in seen: continue
            seen.add(n)
            for m, l, w in self.adj[n]:
                if not w.rail and m not in seen and d+l < far: heapq.heappush(q, (d+l, m))
        return False

    def at(self, w, p):
        s = w.line.project(shapely.Point(p)); return float(np.interp(s, w.s, [self.y[n] for n in w.nodes]))

    def spread(self, seeds, grade, down=False):
        """From every raised or sunken point the streets around return to the ground at a steady slope."""
        q = [(-abs(h), n) for n, h in seeds.items()]; heapq.heapify(q); best = {}
        while q:
            d, n = heapq.heappop(q); d = -d
            if d <= best.get(n, 0): continue
            best[n] = d
            for m, l, w in self.adj[n]:
                if down and w.bridge: continue
                g = grade if w.kind not in ('rail', 'motorway') else .02
                e = d-l*g
                if e > best.get(m, 0) and e > .05: heapq.heappush(q, (-e, m))
        for n, d in best.items(): self.y[n] = -d if down else max(self.y[n], d)

    def dive(self):
        """The light rail tunnel passes below whatever else is under the street."""
        low = [w for w in self.ways if w.kind != 'light_rail' and min(self.y[n] for n in w.nodes) < -.5]; T = STRtree(np.array([w.line for w in low])); deep = {}
        for w in self.ways:
            if w.kind != 'light_rail' or not w.tunnel: continue
            for n, p in zip(w.nodes, w.p):
                for i in T.query(shapely.Point(p), predicate='dwithin', distance=22):
                    if low[i].line.distance(shapely.Point(p)) < low[i].width/2+5 and self.at(low[i], p) < -.5: deep[n] = min(deep.get(n, 0), self.at(low[i], p)-5.4)
        q = [(d, n) for n, d in deep.items()]; heapq.heapify(q); best = {}
        while q:
            d, n = heapq.heappop(q)
            if d >= best.get(n, self.y[n]): continue
            best[n] = d
            for m, l, w in self.adj[n]:
                if w.rail and d+l*.08 < self.y[m]: heapq.heappush(q, (d+l*.08, m))
        for n, d in best.items(): self.y[n] = d
        # A stop beside a portal stays level: its ramp begins past the platform and goes on inside the tunnel.
        flat = {}
        for n, t in self.tags.items():
            if t.get('railway') in ('tram_stop', 'stop') and n in self.adj and any(w.kind == 'light_rail' for _, _, w in self.adj[n]) and self.y[n] > -1.5: flat[n] = 0.
        q = [(d, n) for n, d in flat.items()]; heapq.heapify(q); best = {}
        while q:
            d, n = heapq.heappop(q)
            if d >= best.get(n, 1e9): continue
            best[n] = d; h = -max(0, d-38)*.1
            if h > self.y[n]: self.y[n] = h
            for m, l, w in self.adj[n]:
                if w.kind == 'light_rail' and d+l < 90: heapq.heappush(q, (d+l, m))

    def underpass(self, w):
        """A short tunnel under a junction: open ramps lead down to it and are back at street level by the next junction."""
        for n in w.nodes: self.y[n] = min(self.y[n], -CLEAR)
        for end, prev in ((w.nodes[0], w.nodes[1]), (w.nodes[-1], w.nodes[-2])):
            run, d = [(end, 0.)], 0.
            while d < 110:
                nxt = [(m, l, x) for m, l, x in self.adj[run[-1][0]] if m != prev and not x.rail]
                if len(nxt) != 1 or nxt[0][2].bridge: break
                prev = run[-1][0]; d += nxt[0][1]; run.append((nxt[0][0], d))
                if nxt[0][2].tunnel: break
            if d < 20: continue
            for n, q in run[1:]: self.y[n] = min(self.y[n], -CLEAR*(1-q/d))

    def corridor(self):
        """The Ayalon: highway, railway and river share one cutting, and the city's streets cross it on level bridges."""
        axis = [w for w in self.ways if w.kind == 'motorway' and (w.tags.get('name:en') or '').startswith('Ayalon') and not w.bridge]
        ids = {w.id for w in axis}
        P = np.array([p for u, v, p in self.over if v.id in ids and not u.rail and not u.kind.startswith('motorway') and u.level > v.level])
        near = lambda p: np.hypot(*(P-p).T).min()
        depth = lambda p: max(0., CUT-max(0, near(p)-160)*.02)
        fall, pts = {}, []
        for w in axis:
            for n, p in zip(w.nodes, w.p):
                d = depth(p)
                if d > .1: fall[n] = -d; pts.append(p)
        self.axis = np.array(pts); T = STRtree(shapely.points(self.axis))
        for w in self.ways:
            if w.kind != 'rail' or w.bridge: continue
            for n, p in zip(w.nodes, w.p):
                if len(T.query(shapely.Point(p), predicate='dwithin', distance=75)): fall[n] = -depth(p)
        # Whatever else a street bridge crosses here lies in the cutting too: the fast lane and the ramps.
        for u, v, p in self.over:
            if v.id in ids or not v.kind.startswith(('motorway', 'trunk')) or u.kind.startswith('motorway') or u.level <= v.level or near(p) > 130: continue
            for n, q in zip(v.nodes, v.p):
                if math.dist(p, q) < 30: fall[n] = -CUT
        return fall

@functools.cache
def net(): return Net()

if __name__ == '__main__':
    import time; t = time.time(); n = net(); w = n.ways
    print(len(w), 'ways', round(time.time()-t, 1), 's; raised', sum(x.h.max() > .1 for x in w), 'sunken', sum(x.h.min() < -.1 for x in w), 'bus lanes', sum(bool(x.bus) for x in w))
    print(collections.Counter(round(float(x.h.max())) for x in w))
