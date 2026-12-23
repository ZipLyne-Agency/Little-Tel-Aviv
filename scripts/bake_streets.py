"""Bakes the built street level into public/data: bridges, cuttings, the Red Line tunnel and its stations, lane paint.
Also leaves the street surface itself for bake_city.py. Heights and widths come from net.py.
Run by scripts/bake.sh."""
import collections, json, math, os, pickle
import numpy as np, shapely, shapely.ops
from scipy.spatial import Delaunay
from shapely import STRtree
from net import C, FRAME, X0, X1, Z0, Z1, net
import paths

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data')
SIZE = 1500.
N = net()
# What a triangle is made of; src/works.ts colors them.
ASPHALT, WALL, BED, WATER, SHELL, FLOOR, EDGE, PARAPET, MOUTH, RAILBED, STREET, WALK, SLAB = range(13)

def polys(g):
    p = shapely.get_parts(np.atleast_1d(g).ravel())
    out = []
    for q in p:
        if q.geom_type == 'Polygon': out.append(q)
        elif q.geom_type in ('MultiPolygon', 'GeometryCollection'): out += polys(q)
    return [q for q in out if q.area > .5]
union = lambda g: shapely.union_all(np.array(list(g))) if len(g) else shapely.Polygon()

# ---- cut every street into stretches on the ground, raised, or sunken ----
used = set(json.load(open(C+'osm/used.json'))) if os.path.exists(C+'osm/used.json') else set()
class Part:
    __slots__ = 'w a b p h line poly state'.split()
def parts():
    out = []
    for w in N.ways:
        if w.kind == 'service' and w.id not in used: continue
        if w.rail and (w.kind != 'rail' and w.kind != 'light_rail'): continue
        s = np.where(w.h > .1, 1, np.where(w.h < -.1, -1, 0)); e = np.where(np.abs(s[1:]) > np.abs(s[:-1]), s[1:], s[:-1]); i = 0
        while i < len(e):
            j = i
            while j+1 < len(e) and e[j+1] == e[i]: j += 1
            q = Part(); q.w, q.a, q.b, q.p, q.h, q.state = w, i, j+1, w.p[i:j+2], w.h[i:j+2], int(e[i]); q.line = shapely.LineString(q.p)
            q.poly = None; out.append(q); i = j+1
    return out
P = parts()
ends = collections.Counter(n for w in N.ways if not w.rail and (w.kind != 'service' or w.id in used) for n in (w.nodes[0], w.nodes[-1]))
def carriage(q, extra=0.):
    """The street's own surface; ends that meet another street are rounded so they run into it."""
    w = q.w; g = shapely.buffer(q.line, w.width/2+extra, cap_style='flat', join_style='round', quad_segs=4); r = w.width/2+extra
    for k, i in ((0, q.a), (-1, q.b)):
        if i in (0, len(w.nodes)-1) and ends[w.nodes[i]] > 1: g = g.union(shapely.Point(q.p[k]).buffer(r-.02, quad_segs=5))
    return g
roads = [q for q in P if not q.w.rail]
for q in roads: q.poly = carriage(q)
covered = lambda q: q.w.tunnel
ground = [q for q in roads if q.state == 0 and not covered(q)]

def smooth(u):
    """Closes hairline gaps between lanes and rounds the curb at every street corner."""
    u = u.buffer(.7, quad_segs=2).buffer(-.7, quad_segs=2); f = u.buffer(4.5, quad_segs=5).buffer(-4.5, quad_segs=5).difference(u)
    return union([u]+[p.buffer(.03) for p in polys(f) if p.area < 16])

tiles = collections.defaultdict(lambda: collections.defaultdict(list))
def tiled(geo, pad=0):
    """Union in squares, so a whole city of streets stays quick."""
    t = STRtree(geo); out = []
    for i in range(math.ceil((X1-X0)/SIZE)):
        for j in range(math.ceil((Z1-Z0)/SIZE)):
            b = shapely.box(X0+i*SIZE, Z0+j*SIZE, X0+(i+1)*SIZE, Z0+(j+1)*SIZE); k = t.query(b.buffer(20))
            if len(k): out.append(shapely.intersection(smooth(union(shapely.make_valid(geo[k]))), b))
    return out
def turns():
    """Room at the corners for the buses that turn there, and a lane under the few stretches no map shows."""
    pts, corner = paths.bus_places(FRAME); low = np.abs(pts[:, 2]) < .3; box = shapely.polygons(corner[low]); T = STRtree(np.array([q.poly for q in ground])); out = np.ones(len(box)*4, bool)
    i, _ = T.query(shapely.points(corner[low].reshape(-1, 2)), predicate='within'); out[i] = False; k = out.reshape(-1, 4).any(1)
    lanes = [shapely.LineString(g).buffer(2.4) for g in json.load(open(C+'osm/unmapped.json')) if len(g) > 1]
    print('bus places that need a wider corner', int(k.sum()), 'of', len(k), 'unmapped lanes', len(lanes)); return list(shapely.buffer(box[k], .4))+lanes
surface = tiled(np.array([q.poly for q in ground]+turns()))
pickle.dump(surface, open(C+'osm/roads.pkl', 'wb')); print('street surface km2', round(sum(s.area for s in surface)/1e6, 2))
ST = STRtree(np.array(surface))
def on_street(g):
    k = ST.query(g); return union([shapely.intersection(surface[i], g) for i in k]) if len(k) else shapely.Polygon()

# ---- meshes ----
class Mesh:
    def __init__(self): self.v, self.k, self.i = [], [], []
    def add(self, v, kind, tri):
        n = len(self.v); self.v += [tuple(p) for p in v]; self.k += [kind]*len(v); self.i += [(a+n, b+n, c+n) for a, b, c in tri]
    def quad(self, a, b, c, d, kind): self.add([a, b, c, d], kind, [(0, 1, 2), (0, 2, 3)])
layers = {k: Mesh() for k in ('pit', 'glass', 'deck', 'lid')}

class Height:
    """Height of a surface at any point: that of the nearest street or track among the given ones."""
    def __init__(self, qs):
        self.g = np.array([shapely.LineString(np.column_stack((q.p, q.h))) for q in qs]); self.f = np.array([q.line for q in qs]); self.t = STRtree(self.f)
    def __call__(self, xy):
        xy = np.asarray(xy, float); pt = shapely.points(xy); i, j = self.t.query_nearest(pt, all_matches=False); out = np.zeros(len(xy))
        s = shapely.line_locate_point(self.f[j], pt[i])
        for a, b, d in zip(i, j, s):
            c = shapely.get_coordinates(self.g[b], include_z=True); r = np.r_[0, np.cumsum(np.hypot(*np.diff(c[:, :2], axis=0).T))]; out[a] = np.interp(d, r, c[:, 2])
        return out

class Land:
    """Height of the ground between sunken streets and tracks: level with each of them along its own bed, and an even slope from one to the next."""
    def __init__(self, qs, soft=.1): self.q = qs; self.f = np.array([foot(q, .5) for q in qs]); self.t = STRtree(self.f); self.near = Height(qs); self.soft = soft
    def __call__(self, xy):
        xy = np.asarray(xy, float); pt = shapely.points(xy); i, j = self.t.query(pt, predicate='dwithin', distance=60); d = shapely.distance(self.f[j], pt[i]); z = np.zeros(len(i))
        for b in np.unique(j):
            m = j == b; q = self.q[b]; z[m] = np.interp(shapely.line_locate_point(q.line, pt[i[m]]), np.r_[0, np.cumsum(np.hypot(*np.diff(q.p, axis=0).T))], q.h)
        w = 1/(d+self.soft)**2; a, b = np.zeros(len(xy)), np.zeros(len(xy)); np.add.at(a, i, w*z); np.add.at(b, i, w); far = b == 0; out = a/np.where(far, 1, b)
        if far.any(): out[far] = self.near(xy[far])
        # Inside a bed the lowest one there decides, so nothing pokes through it.
        low = np.full(len(xy), 9.); k = d < .01; np.minimum.at(low, i[k], z[k]); return np.minimum(out, low)

def sheet(mesh, g, height, kind, step=7., inside=0., lift=0.):
    """Lays a surface over a polygon, following the given height."""
    for p in polys(shapely.segmentize(shapely.simplify(shapely.make_valid(g), .06), step)):
        if p.area < 1.5: continue
        q = p; pts = [np.asarray(r.coords)[:-1] for r in (q.exterior, *q.interiors)]; v = np.concatenate(pts)
        if inside:
            x0, z0, x1, z1 = p.bounds; a, b = np.meshgrid(np.arange(x0+inside/2, x1, inside), np.arange(z0+inside/2, z1, inside)); c = np.column_stack((a.ravel(), b.ravel()))
            if len(c): shapely.prepare(p); core = p.buffer(-inside*.3); v = np.concatenate([v, c[shapely.contains_xy(core, c)]]) if not core.is_empty else v
            t = Delaunay(v).simplices; m = v[t].mean(1); t = t[shapely.contains_xy(p.buffer(.02), m)]
            tri = v[t]
        else:
            t = shapely.get_parts(shapely.constrained_delaunay_triangles(q)); tri = shapely.get_coordinates(t).reshape(-1, 4, 2)[:, :3]
        u, i = np.unique(np.round(tri.reshape(-1, 2), 2), axis=0, return_inverse=True); i = i.reshape(-1, 3); a, b, c = u[i[:, 0]], u[i[:, 1]], u[i[:, 2]]
        f = (b[:, 0]-a[:, 0])*(c[:, 1]-a[:, 1])-(b[:, 1]-a[:, 1])*(c[:, 0]-a[:, 0]) > 0; i[f] = i[f][:, ::-1]
        y = height(u)+lift if callable(height) else np.full(len(u), height+lift)
        mesh.add(np.column_stack((u[:, 0], y, u[:, 1])), kind, i)

def rings(g, step=6.):
    """Boundary edges with the polygon on their left as seen on the map: (a, b, unit normal pointing out)."""
    for p in polys(shapely.segmentize(shapely.simplify(g, .06), step)):
        p = shapely.geometry.polygon.orient(p)
        for r in (p.exterior, *p.interiors):
            c = np.asarray(r.coords)
            for a, b in zip(c, c[1:]):
                d = b-a; l = math.hypot(*d)
                if l > .02: yield a, b, np.array([d[1], -d[0]])/l

# ---- the cuttings: Ayalon corridor and road underpasses ----
sunk = [q for q in P if q.state < 0 and q.w.kind != 'light_rail' and not covered(q)]
foot = lambda q, e: q.poly.buffer(e) if q.poly is not None else shapely.buffer(q.line, 2.6+e, cap_style='flat')
is_cut = lambda q: q.h.min() < -.1
wide = [q for q in sunk if q.w.rail or q.w.kind.startswith(('motorway', 'trunk'))]; short = [q for q in sunk if q not in wide]
cutting = union([foot(q, 1.6) for q in wide]); cutting = cutting.buffer(11, quad_segs=3).buffer(-11, quad_segs=3)
heavy = [q for q in P if q.w.kind == 'rail' and not q.w.tunnel]; hh = Height(heavy); beds = STRtree(np.array([q.line for q in heavy])); halts = []
for w in N.raw['ways']:
    t = w['tags']
    if t.get('railway') != 'platform' or t.get('light_rail') == 'yes' or t.get('construction'): continue
    p = [N.xy[i] for i in w['nodes']]; g = shapely.Polygon(p) if p[0] == p[-1] and len(p) > 3 else shapely.LineString(p).buffer(2.6, cap_style='flat')
    g = shapely.make_valid(g).intersection(FRAME); c = g.centroid; k = beds.query(g.buffer(9), predicate='intersects')
    if len(k) and g.area > 60: halts.append((g.difference(union([shapely.buffer(heavy[i].line, 1.6, cap_style='flat') for i in k])), float(hh([[c.x, c.y]])[0])))
cutting = union([cutting]+[g.buffer(.4) for g, y in halts if y < -1])
river = [w for w in N.raw['ways'] if w['tags'].get('waterway') in ('river', 'canal', 'stream') and 'איילון' in w['tags'].get('name', '')]
river = union([shapely.LineString([N.xy[i] for i in w['nodes']]).buffer(7, cap_style='flat') for w in river if w['tags'].get('tunnel') is None])
# Along the sunken highway the river lies in the cutting for its whole width, banks included.
along = river.buffer(9).intersection(cutting.buffer(45)); cutting = union([cutting, along]); cutting = union([cutting, cutting.buffer(12, quad_segs=2).buffer(-12, quad_segs=2).intersection(river.buffer(45))])
# The river and the slopes between two carriageways belong to the cutting as well: no block of high ground is left standing in it.
cutting = union([shapely.Polygon(p.exterior, [h for h in p.interiors if shapely.Polygon(h).area > 40000 and not (shapely.Polygon(h).area < 400000 and shapely.Polygon(h).intersects(river))]) for p in polys(cutting)])
keep = union([q.poly.buffer(.4) for q in ground if not q.w.bridge])          # streets on solid ground stay
raised_ground = union([q.poly for q in roads if q.state > 0 and not q.w.bridge])
# An underpass goes in under the junction through a straight, square mouth.
lids = union([shapely.buffer(q.line, q.w.width/2+1.2, cap_style='flat') for q in roads if covered(q) and q.h.min() < -3])
pit = union([cutting, union([foot(q, .5) for q in short]).difference(lids)]).difference(keep).difference(raised_ground).intersection(FRAME)
pit = union([p for p in polys(pit) if p.area > 60]); hs = Land(sunk); wet = Land(sunk, 14.); M = layers['pit']
dry = union([foot(q, .8) for q in wide]); river = river.difference(dry).intersection(pit)
river = union([r for r in polys(river) if r.area > 120 and r.buffer(-2).area > 20])
bed = lambda xy: hs(xy)-.12
sheet(M, pit.difference(river), bed, BED, 7, 9)
sheet(M, river, lambda xy: wet(xy)-2.4, WATER, 9, 12)
for a, b, n in rings(river): 
    y = hs([a, b]); u = wet([a, b])-2.4; M.quad((a[0], u[0], a[1]), (b[0], u[1], b[1]), (b[0], y[1]-.12, b[1]), (a[0], y[0]-.12, a[1]), WALL)
for q in sunk:
    if not q.w.rail: sheet(M, q.poly.intersection(pit), Height([q]), ASPHALT, 8, 0, 0)
tube_ends = union([q.poly.buffer(1) for q in roads if covered(q) and q.h.min() < -3])
def walls(g, floor, kind, mesh, mouth=None, top=0., ahead=None):
    m = mouth is not None and not mouth.is_empty
    if m: shapely.prepare(mouth)
    for a, b, n in rings(g):
        y = floor([a, b])
        if max(y) > -.12: 
            if min(y) > -.12: continue
        k = MOUTH if m and mouth.contains(shapely.Point((a+b)/2+n*.8)) and (ahead is None or ahead((a+b)/2, n)) else kind
        mesh.quad((a[0], y[0], a[1]), (b[0], y[1], b[1]), (b[0], top, b[1]), (a[0], top, a[1]), k)
walls(pit, bed, WALL, M, tube_ends)

# ---- the Red Line: open ramps, and a tunnel seen through a glass street ----
lines = {r['id']: paths.track(r) for r in N.rels if r['tags'].get('route') == 'light_rail' and r['tags'].get('ref') in ('R1', 'R2', 'R3')}
mine = {i for r in N.rels if r['id'] in lines for t, i, role in r['members'] if t == 'w'}
rail = [q for q in P if q.w.kind == 'light_rail' and q.w.id in mine]; low = [q for q in rail if q.h.min() < -.1]; hr = Height(low)
stations, seen = [], []
for i, (path, tun, stops) in lines.items():
    ls = shapely.LineString(path[:, :2])
    for c in stops:
        s = ls.project(shapely.Point(c)); r = np.r_[0, np.cumsum(np.hypot(*np.diff(path[:, :2], axis=0).T))]
        # A stop is where the front of the train halts; its platform reaches back along the whole train.
        stations.append((c, shapely.ops.substring(ls, max(0, s-76), min(ls.length, s+5)), float(np.interp(s, r, path[:, 2]))))
near = lambda g, d: shapely.buffer(g, d, cap_style='flat', quad_segs=4)
tube = union([near(q.line, 3.5) for q in low]).buffer(2.5, quad_segs=3).buffer(-2.5, quad_segs=3)
under = union([near(g, 6.4) for c, g, y in stations if y < -1]); hall = union([tube, under]).buffer(2.5, quad_segs=3).buffer(-2.5, quad_segs=3)
hidden = pit.buffer(.3)   # below an open underpass: that street is what shows there
def shallow(q):
    """The stretches of track too close to the street to fit under it."""
    m = np.maximum(q.h[1:], q.h[:-1]) > -4.2; return [shapely.LineString(q.p[i:i+2]) for i in np.flatnonzero(m)]
opened = union([near(g, 3.5) for q in low for g in ([q.line] if not q.w.tunnel else shallow(q))]).buffer(2.5, quad_segs=3).buffer(-2.5, quad_segs=3)
# Elifelet lies in a trench open to the sky, under its own fabric roof.
eli = [N.xy[i] for w in N.raw['ways'] if w['tags'].get('railway') == 'platform' and w['tags'].get('name') == 'אליפלט' for i in w['nodes']]; eli = [(c, g, y) for c, g, y in stations if min(math.dist(c, p) for p in eli) < 45]
opened = union([opened]+[near(g, 7) for c, g, y in eli])
# Beside an underpass only a strip of the tunnel would show, so it stays closed there; what opens is at least a track wide and a train car long.
hall = union([p for p in polys(hall.difference(hidden).buffer(-2.6, join_style='mitre').buffer(2.6, join_style='mitre').intersection(FRAME)) if p.area > 220]); ramp = opened.intersection(hall); glass = union(polys(hall.difference(ramp.buffer(.01))))
floor = lambda xy: hr(xy)-.18
sheet(M, hall, floor, FLOOR, 7, 9)
cut_off = hidden.buffer(.8); shapely.prepare(cut_off)
rail_lines = STRtree(np.array([q.line for q in low]))
def ahead(p, n):
    """Whether the tunnel goes on through this wall, rather than running along it."""
    l = low[rail_lines.nearest(shapely.Point(p))].line; s = l.project(shapely.Point(p)); a, b = l.interpolate(max(0, s-2)), l.interpolate(s+2); d = math.hypot(b.x-a.x, b.y-a.y) or 1; return abs((b.x-a.x)*n[0]+(b.y-a.y)*n[1])/d > .6
walls(hall, floor, SHELL, M, cut_off, ahead=ahead)
G = layers['glass']; st = on_street(glass); sheet(G, st, 0., STREET, 30); sheet(G, glass.difference(st), 0., WALK, 30)
for a, b, n in rings(hall):
    if not cut_off.contains(shapely.Point((a+b)/2+n*.6)): G.quad((a[0], 0, a[1]), (b[0], 0, b[1]), (b[0]-n[0]*.28, 0, b[1]-n[1]*.28), (a[0]-n[0]*.28, 0, a[1]-n[1]*.28), EDGE)
print('cuttings', round(pit.area/1e4, 1), 'ha, tunnel glass', round(glass.area/1e4, 1), 'ha, ramps', round(ramp.area/1e4, 2), 'river', round(river.area/1e4, 2))

# ---- platforms ----
D = layers['deck']; tracks = union([near(shapely.LineString(p[:, :2]), 1.52) for p, _, _ in lines.values()])
mapped = []
for w in N.raw['ways']:
    t = w['tags']
    if t.get('railway') != 'platform' or t.get('train') == 'yes' or t.get('construction'): continue
    p = [N.xy[i] for i in w['nodes']]; g = shapely.Polygon(p) if p[0] == p[-1] and len(p) > 3 else shapely.LineString(p).buffer(1.8, cap_style='flat')
    if g.is_valid and tracks.distance(g) < 9: mapped.append(g)
done, plat = [], []
for c, g, y in stations:
    if any(math.dist(c, d) < 1 for d in done): continue
    done.append(c); level = y+.95
    if y > -1:
        own = [m for m in mapped if m.distance(shapely.Point(c)) < 45]
        body = union(own).difference(tracks) if own else None
        if body is None or body.area < 60: body = near(g, 4.9).difference(near(g, 1.52)).difference(tracks.buffer(1.4))
        body = body.intersection(near(g, 12))
    else: body = near(g, 5.6).difference(tracks.buffer(0))
    plat.append((body, level, y))
top = collections.defaultdict(list)
for body, level, y in plat: top[round(y, 1)].append(body)
count = 0
for y, bs in top.items():
    u = union(bs).difference(tracks)
    if y < -1: u = u.intersection(hall)
    for p in polys(u):
        p = p.buffer(-.4).buffer(.4)
        for p in polys(p):
            if p.area < 40: continue
            count += 1; m = M if y < -1 else D; h = (lambda xy: hr(xy)+.95) if y < -1 else .95
            strip = p.intersection(tracks.buffer(.62)); sheet(m, strip, h, EDGE, 9); sheet(m, p.difference(strip), h, SLAB, 9)
            for a, b, n in rings(p): 
                z = h([a, b]) if callable(h) else (h, h); m.quad((a[0], z[0]-1.15, a[1]), (b[0], z[1]-1.15, b[1]), (b[0], z[1], b[1]), (a[0], z[0], a[1]), WALL)
print('stations', len(done), 'platforms', count, 'mapped', len(mapped))
def axis(g):
    """Middle, heading, length and width of a long shape."""
    r = shapely.get_coordinates(shapely.minimum_rotated_rectangle(g))[:4]; u, v = r[1]-r[0], r[2]-r[1]
    if np.hypot(*u) < np.hypot(*v): u, v = v, u
    return r.mean(0), math.atan2(u[1], u[0]), float(np.hypot(*u)), float(np.hypot(*v))
things = []       # what stands on them: which model, where, which way it faces, how wide
def stand(kind, x, y, z, a, wide=1.): things.append([kind, round(float(x), 2), round(float(y), 2), round(float(z), 2), round(float(a), 3), round(float(wide), 2)])
raised_beds = union([shapely.buffer(q.line, 2.25, cap_style='flat') for q in heavy])
for g, y in halts:
    low_ = y < -1; m = M if low_ else D; h = lambda xy: hh(xy)+1.
    for p in polys(shapely.simplify(g.buffer(-.1).buffer(.1, quad_segs=2), .05)):
        if p.area < 50: continue
        tidy = lambda g: g.buffer(-.04).buffer(.04, quad_segs=2); strip = tidy(p.intersection(raised_beds)); sheet(m, strip, h, EDGE, 9); sheet(m, tidy(p.difference(strip)), h, SLAB, 9)
        for a, b, n in rings(p):
            z = h([a, b]); lo = (0, 0) if y > 1.2 else (z[0]-1.15, z[1]-1.15); m.quad((a[0], lo[0], a[1]), (b[0], lo[1], b[1]), (b[0], z[1], b[1]), (a[0], z[0], a[1]), WALL)
        c, a, l, w = axis(p); u = np.array([math.cos(a), math.sin(a)]); n = max(1, int(l*.62//12))
        for i in range(n):
            q = c+u*(i-(n-1)/2)*12; near_ = shapely.LineString([q-np.array([-u[1], u[0]])*20, q+np.array([-u[1], u[0]])*20]).intersection(p)
            if near_.is_empty: continue
            q = np.array(near_.centroid.coords[0]); wq = near_.length
            if wq > 2.2: stand('canopy', q[0], h([q])[0], q[1], a, min(1, (wq+1.2)/6.2))
rails_ = union([shapely.LineString(p[:, :2]) for p, _, _ in lines.values()])
for body, level, y in plat:
    if y < -1: continue
    for p in polys(body):
        c, a, l, w = axis(p)
        if l < 18: continue
        u = np.array([math.cos(a), math.sin(a)])
        for d in ((-l*.24, l*.24) if l > 44 else (0,)):
            q = c+u*d; r = np.array([-u[1], u[0]]); cut_ = shapely.LineString([q-r*12, q+r*12]).intersection(p)
            if cut_.is_empty or cut_.length < 1.9: continue
            q = np.array(cut_.centroid.coords[0]); t = np.array(shapely.ops.nearest_points(rails_, shapely.Point(q))[0].coords[0])-q; side = 1 if t@r > 0 else -1
            back = max(0., cut_.length/2-1.75); q = q-r*side*back; stand('shelter', q[0], level, q[1], a if side > 0 else a+math.pi, min(1, cut_.length/2.9))
for c, g, y in eli[:1]:
    a, b = shapely.get_coordinates(g)[[0, -1]]; m_ = np.array(under.intersection(g.buffer(20)).centroid.coords[0]); stand('elifelet', m_[0], 0, m_[1], math.atan2(*(b-a)[::-1]))
# Overhead line poles outside the tracks, never in a road or on a platform.
taken = union([b.buffer(1) for b, _, _ in plat]); poles = []
for path, _, _ in lines.values():
    r = np.r_[0, np.cumsum(np.hypot(*np.diff(path[:, :2], axis=0).T))]
    for t in np.arange(20, r[-1]-10, 34):
        q = np.array([np.interp(t, r, path[:, k]) for k in range(3)]); e = np.array([np.interp(t+2, r, path[:, k])-np.interp(t-2, r, path[:, k]) for k in (0, 1)]); e /= np.hypot(*e); right = np.array([-e[1], e[0]])
        if q[2] < -.3 or not (X0 < q[0] < X1 and Z0 < q[1] < Z1): continue
        for s_ in (1, -1):
            o = q[:2]+right*2.6*s_; pt = shapely.Point(o)
            if any(math.dist(o, k) < 14 for k in poles) or rails_.distance(pt) < 1.95 or hall.contains(pt) or taken.contains(pt) or not on_street(pt.buffer(.25)).is_empty: continue
            poles.append(o); stand('mast', o[0], max(0, q[2]), o[1], math.atan2(e[1], e[0])+(math.pi if s_ > 0 else 0)); break
json.dump(things, open(f'{OUT}/stations.json', 'w'), separators=(',', ':')); print('railway platforms', len(halts), 'standing', dict(collections.Counter(t[0] for t in things)))

# ---- bridges and the ramps up to them ----
up = [q for q in roads if q.state > 0]; flat = [q for q in roads if q.state == 0 and q.w.bridge and not covered(q)]
big = [q for q in flat if q.poly.intersection(pit).area > 15]
rails_up = [q for q in P if q.w.kind == 'rail' and (q.state > 0)]
groups = collections.defaultdict(list)
for q in up+big: groups[q.w.level if q.w.bridge else 0].append(q)
G_ = [(k, qs, tiled(np.array([q.poly for q in qs]))) for k, qs in groups.items()]
solid = {}; ha = {k: Height(qs) for k, qs, _ in G_}; everything = STRtree(np.array([q.poly for q in roads])); hall_all = {}
def joins(m, y, me):
    """Whether the street carries on past this edge at about the same height."""
    for i in everything.query(shapely.Point(m), predicate='intersects'):
        q = roads[i]
        if covered(q): continue
        z = Height([q])([m])[0]
        if abs(z-y) < .8: return True
    return False
for level, qs, surf in G_:
    h = ha[level]; bridge = union([q.poly.buffer(.3) for q in qs if q.w.bridge]); shapely.prepare(bridge)
    whole = union(surf); sheet(D, whole, h, ASPHALT, 8, 0, .02 if level == 0 else .03)
    for a, b, n in rings(whole, 8):
        m = (a+b)/2; y = h([a, b])
        if max(y) < .12 and not bridge.contains(shapely.Point(m-n*.4)): continue
        if joins(m+n*.7, y.mean(), level): continue
        hang = bridge.contains(shapely.Point(m-n*.4)); lo = y-1.25 if hang else np.minimum(y-.1, 0); hi = y+(.85 if hang or max(y) > 1 else .25); i0, i1 = a-n*.3, b-n*.3
        D.quad((a[0], lo[0], a[1]), (b[0], lo[1], b[1]), (b[0], hi[1], b[1]), (a[0], hi[0], a[1]), PARAPET)
        D.quad((a[0], hi[0], a[1]), (b[0], hi[1], b[1]), (i1[0], hi[1], i1[1]), (i0[0], hi[0], i0[1]), PARAPET)
        D.quad((i0[0], hi[0], i0[1]), (i1[0], hi[1], i1[1]), (i1[0], y[1], i1[1]), (i0[0], y[0], i0[1]), PARAPET)
# Columns under the longer bridges, wherever they do not stand in a road.
busy = STRtree(np.array([q.poly for q in roads]+[near(q.line, 2.4) for q in P if q.w.rail])); owner = roads+[q for q in P if q.w.rail]; pillars = 0
for q in up+big:
    if not q.w.bridge or q.line.length < 24: continue
    n = int(q.line.length//26)
    for i in range(1, n+1):
        s = q.line.length*i/(n+1); c = np.array(q.line.interpolate(s).coords[0]); y = float(np.interp(s, np.r_[0, np.cumsum(np.hypot(*np.diff(q.p, axis=0).T))], q.h))-1.2
        base = float(bed([c])[0]) if pit.contains(shapely.Point(c)) else 0.
        if y-base < 2 or any(owner[j] is not q and owner[j].w.level < q.w.level for j in busy.query(shapely.Point(c).buffer(1.2), predicate='intersects')): continue
        r = [(math.cos(t)*.75+c[0], math.sin(t)*.75+c[1]) for t in np.linspace(0, 2*math.pi, 9)]; pillars += 1
        for (ax, az), (bx, bz) in zip(r, r[1:]): D.quad((ax, base, az), (bx, base, bz), (bx, y, bz), (ax, y, az), WALL)
for q in rails_up:
    g = near(q.line, 2.5); h = Height([q]); sheet(D, g, h, RAILBED, 8)
    for a, b, n in rings(g, 8):
        y = h([a, b]); lo = y-1.1 if q.w.bridge else np.minimum(y-.1, 0)
        D.quad((a[0], lo[0], a[1]), (b[0], lo[1], b[1]), (b[0], y[1], b[1]), (a[0], y[0], a[1]), WALL)
print('raised', len(up), 'level bridges', len(big), 'columns', pillars)

# The ground's own depth, with a hole over every cutting, so what lies below shows only through the holes.
holes = union([pit, hall]); sheet(layers['lid'], FRAME.buffer(-1).difference(holes), 0., 0, 4000)

# ---- paint ----
DASH, SOLID, YELLOW, ZEBRA, STOP, STEEL, CENTER = range(7)
strokes = []
busy_node = collections.defaultdict(list)
drawn = [w for w in N.ways if not w.rail and not w.tunnel and (w.kind != 'service' or w.id in used)]
for w in drawn:
    for i, n in enumerate(w.nodes):
        if n >= 0: busy_node[n].append((w, i))
def junctions():
    """Circles around real crossings of streets; paint stops there."""
    out = []
    for n, ws in busy_node.items():
        arms = sum(1 if i in (0, len(w.nodes)-1) else 2 for w, i in ws)
        if arms > 2 and len({w.id for w, _ in ws}) > 1:
            # A lane splitting off is no junction: look for streets that meet at an angle.
            d = [math.atan2(*(w.p[min(i+1, len(w.p)-1)]-w.p[max(i-1, 0)])[::-1]) % math.pi for w, i in ws]; spread = max(min(abs(a-b), math.pi-abs(a-b)) for a in d for b in d)
            if spread > .45: out.append(shapely.Point(N.xy[n]).buffer(max(w.width for w, _ in ws)/2+3.2, quad_segs=3))
    return out
J = np.array(junctions()); JT = STRtree(J)
ROAD = np.array([w.line.buffer(max(.5, w.width/2-.6), cap_style='flat') for w in drawn]); RT = STRtree(ROAD)
def merged(w):
    """Where another street joins or splits off, both roadways are one bare surface."""
    out = []
    for k in RT.query(w.line.buffer(w.width/2, cap_style='flat'), predicate='intersects'):
        o = drawn[k]
        if o is w: continue
        g = ROAD[k].intersection(w.line)
        c = shapely.Point(o.line.interpolate(o.line.project(w.line.interpolate(.5, normalized=True)))) if g.is_empty else g.representative_point()
        if abs(np.interp(w.line.project(c), w.s, w.h)-np.interp(o.line.project(c), o.s, o.h)) < 1.5: out.append(ROAD[k])
    return union(out) if out else None
def shift(p, d):
    u = np.diff(p, axis=0); u /= np.hypot(*u.T)[:, None]; m = np.vstack([u[:1], u[:-1]+u[1:], u[-1:]]); m /= np.hypot(*m.T)[:, None]
    k = 1/np.clip((m*np.vstack([u, u[-1:]])).sum(1), .7, 1); return np.column_stack((p[:, 0]-m[:, 1]*d*k, p[:, 1]+m[:, 0]*d*k))
bare, zebras, zebra_h = {}, [], []
def put(kind, w, d, width):
    p = shift(w.p, d); g = shapely.LineString(np.column_stack((p, w.h))); k = JT.query(g)
    if w.id not in bare: bare[w.id] = merged(w)
    if bare[w.id] is not None: g = shapely.difference(g, bare[w.id])
    if len(k): g = shapely.difference(g, union(J[k]))
    # A crossing on the street below a bridge leaves the bridge alone.
    k = np.array([i for i in CT.query(g, predicate='intersects') if abs(np.interp(w.line.project(zebras[i].centroid), w.s, w.h)-zebra_h[i]) < 1.5], int)
    if len(k): g = shapely.difference(g, union(CROSS[k]))
    for q in shapely.get_parts(g):
        if q.length > (9 if len(k) else 3): strokes.append((kind, width, shapely.get_coordinates(q, include_z=True)))
for w in drawn:
    if w.kind in ('service', 'living_street'): continue
    # Crossings and stop lines at their mapped place, across the whole street.
    for i, n in enumerate(w.nodes):
        t = N.tags.get(n) if n >= 0 else None
        if not t: continue
        u = w.p[min(i+1, len(w.p)-1)]-w.p[max(i-1, 0)]; u = u/(np.hypot(*u) or 1); v = np.array([-u[1], u[0]]); c, y = w.p[i], w.h[i]
        if t.get('highway') == 'crossing' and t.get('crossing') not in ('unmarked', 'no') and t.get('crossing:markings') != 'no':
            h = w.width/2-.35; g = shapely.LineString([c-v*h, c+v*h]).buffer(1.8, cap_style='flat')
            # One crossing is often mapped on both of two streets that run together.
            if any(shapely.intersection(g, z).area > .2*min(g.area, z.area) for z in zebras if abs(z.centroid.x-c[0]) < 40 and abs(z.centroid.y-c[1]) < 40): continue
            zebras.append(g); zebra_h.append(y); strokes.append((ZEBRA, 3.6, np.array([[*(c-v*h), y], [*(c+v*h), y]])))
            if t.get('crossing') == 'traffic_signals' or t.get('crossing:signals') == 'yes':
                for s, on in ((-1, True), (1, not w.oneway)):
                    if on:
                        a, b = (0, h) if not w.oneway else (-h, h)
                        if s > 0: a, b = -b, -a
                        o = c+u*s*3.4; strokes.append((STOP, .4, np.array([[*(o+v*a), y], [*(o+v*b), y]])))
# Lane lines end at the stop line, and none run on between a crossing and the junction behind it.
CROSS = np.array([z.buffer(2.6, join_style='mitre') for z in zebras]); CT = STRtree(CROSS)
for w in drawn:
    if w.kind in ('service', 'living_street'): continue
    room = w.width-sum(w.park); lw = room/w.lanes; start = -w.width/2+w.park[0]
    for i in range(1, w.lanes):
        d = start+i*lw
        if not w.oneway and i == w.back: put(CENTER if w.kind in ('residential', 'unclassified') else SOLID, w, d, .14)
        elif w.bus and (i in w.bus or i-1 in w.bus): put(YELLOW, w, d, .2)
        else: put(DASH, w, d, .13)
    if w.kind.startswith(('motorway', 'trunk')) or w.width > 12:
        for d in (-w.width/2+.45, w.width/2-.45): put(SOLID, w, d, .13)
for q in P:
    if q.w.kind == 'rail' and not q.w.tunnel:
        p = shapely.get_coordinates(shapely.simplify(shapely.LineString(np.column_stack((q.p, q.h))), .03), include_z=True)
        strokes.append((STEEL, 3.0, p))
# Pitches have their lines too.
for name, inset in (('turf', 1.2), ('court', .9)):
    for g, sport in pickle.load(open(C+'osm/lots.pkl', 'rb')).get(name, []):
        box = shapely.minimum_rotated_rectangle(g)
        if box.geom_type != 'Polygon' or g.area < .8*box.area or g.area < 150 or not FRAME.contains(box): continue
        r = np.asarray(box.buffer(-inset, join_style='mitre').exterior.coords)
        if len(r) != 5: continue
        if math.dist(r[0], r[1]) < math.dist(r[1], r[2]): r = np.vstack([r[1:], r[1:2]])
        m0, m1, mid = (r[0]+r[1])/2, (r[2]+r[3])/2, (r[0]+r[2])/2; wide = math.dist(r[1], r[2]); q = max(.12, min(.2, wide/200)); t = np.linspace(0, 2*math.pi, 25); rr = min(9.15, wide*.16)
        for line in (r, np.array([m0, m1]), np.column_stack((mid[0]+rr*np.cos(t), mid[1]+rr*np.sin(t)))): strokes.append((SOLID, q, np.column_stack((line, np.zeros(len(line))))))
# Paint lies on the ground (0), on the glass over the tunnel (1), or on a bridge or in a cutting (2).
drawn_rail = []
for path, _, _ in lines.values():
    keep_ = np.ones(len(path), bool)
    if drawn_rail: keep_ = shapely.distance(shapely.points(path[:, :2]), shapely.union_all([shapely.LineString(p[:, :2]) for p in drawn_rail])) > .7
    drawn_rail.append(path)
    for r in np.split(np.arange(len(path)), np.flatnonzero(np.diff(keep_.astype(int)))+1):
        if not keep_[r[0]] or len(r) < 2: continue
        c = path[max(0, r[0]-1):r[-1]+2]; low_ = c[:, 2] < -.1; e = np.maximum(low_[1:], low_[:-1])
        for i in np.split(np.arange(len(e)), np.flatnonzero(np.diff(e.astype(int)))+1):
            for j in range(i[0], i[-1]+1, 24): strokes.append((STEEL if e[i[0]] else 7, 3.0, c[j:min(j+24, i[-1]+1)+1]))
out, laid = [], collections.Counter(); shapely.prepare(glass); worked = union([pit, ramp])
shapely.prepare(worked)
def write(layer, k, width, c):
    laid[layer] += 1; out.extend([layer, k, width, len(c)]); out.extend(np.round(c[:, [0, 2, 1]], 2).ravel().tolist())
for k, width, c in strokes:
    if not (X0 < c[:, 0].mean() < X1 and Z0 < c[:, 1].mean() < Z1): continue
    if np.abs(c[:, 2]).max() > .1: write(2, k, width, c); continue
    if k not in (STEEL, 7) and len(c) > 2: c = shapely.get_coordinates(shapely.simplify(shapely.LineString(c), .05), include_z=True)
    g = shapely.LineString(c)
    if worked.intersects(g): write(2, k, width, c); continue
    if not glass.intersects(g): write(0, k, width, c); continue
    if k in (ZEBRA, STOP): write(0, k, width, c); write(1, k, width, c); continue
    for part, layer in ((g.difference(glass), 0), (g.intersection(glass), 1)):
        for q in shapely.get_parts(part):
            if q.geom_type == 'LineString' and q.length > .4: write(layer, k, width, np.nan_to_num(shapely.get_coordinates(q, include_z=True)))
np.array(out, '<f4').tofile(f'{OUT}/paint.bin'); print('paint on ground, glass, works', dict(laid))
print('paint', collections.Counter(k for k, *_ in strokes))

# ---- write ----
blob, index = bytearray(), {}
for name, m in layers.items():
    v, k, t = np.array(m.v), np.array(m.k), np.array(m.i); index[name] = []
    c = v[t].mean(1); cell = np.floor((c[:, [0, 2]]-[X0, Z0])/SIZE).astype(int) if name != 'lid' else np.zeros((len(t), 2), int)
    for i, j in np.unique(cell, axis=0):
        f = t[(cell == [i, j]).all(1)]; u, inv = np.unique(f, return_inverse=True); ox, oz = (X0+(i+.5)*SIZE, Z0+(j+.5)*SIZE) if name != 'lid' else (0, 0)
        if name == 'lid': pos = np.column_stack((v[u][:, [0, 2]],)).astype('<f4').tobytes()
        else:
            q = np.round((v[u]-[ox, 0, oz])*20); assert np.abs(q).max() < 32767, (name, np.abs(q).max()); pos = np.column_stack((q, k[u])).astype('<i2').tobytes()
        index[name].append([round(ox, 2), round(oz, 2), len(u), len(f)*3, len(blob)]); blob += pos+inv.astype('<u4').tobytes()
    print(name, len(v), 'points', len(t), 'triangles')
open(f'{OUT}/works.bin', 'wb').write(blob); json.dump(dict(size=SIZE, layers=index), open(f'{OUT}/works.json', 'w'), separators=(',', ':')); print('works.bin', len(blob)//1000, 'kB')
bed_ = union([near(q.line, 2.0) for q in rail]).buffer(3.2, quad_segs=3).buffer(-3.2, quad_segs=3)
heavy = union([near(q.line, 2.5) for q in P if q.w.kind == 'rail' and q.state == 0 and not q.w.tunnel]).buffer(1.5, quad_segs=2).buffer(-1.5, quad_segs=2)
pickle.dump(dict(halts=union([g for g, _ in halts]), decks=union([b for b, _, y in plat if y > -1]), pit=pit, hall=hall, glass=glass, bed=bed_, heavy=heavy, raised=union([s for _, _, ss in G_ for s in ss])), open(C+'osm/holes.pkl', 'wb'))
