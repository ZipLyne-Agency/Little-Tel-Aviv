"""Plans that depend on the street network, written into footprints.json for landmarks.py: the floors of the Central Bus Station
around its bus lanes, and the podium of the Shalom tower where a street passes through it. Run after bake_streets.py."""
import json, os, pickle, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..'))
import numpy as np, shapely
import net
C = os.path.expanduser('~/Library/Caches/tlv-live/osm/'); path = os.path.join(HERE, 'footprints.json'); FP = json.load(open(path)); R = FP['rings']
polys = lambda g: [p for p in shapely.get_parts(shapely.make_valid(g)) if p.geom_type == 'Polygon']
def plain(g, least=30):
    """Pieces without holes: a hole is opened with a hairline cut to the edge."""
    out = []
    for p in polys(g):
        while p.geom_type == 'Polygon' and p.interiors:
            h = shapely.Polygon(p.interiors[0]); c = h.representative_point(); x0, _, x1, _ = p.bounds
            q = polys(p.difference(shapely.LineString([(c.x, c.y), (x1+1, c.y)]).buffer(.02, cap_style='flat'))); p = max(q, key=lambda a: a.area); out += [a for a in q if a is not p]
        out.append(p)
    return [[(round(x, 2), round(z, 2)) for x, z in shapely.simplify(p, .15).exterior.coords[:-1]] for p in out if p.area > least]

src = pickle.load(open(C+'plans.pkl', 'rb')); at = shapely.Point(-985, 1589); N = net.Net()
whole = max((q for q, h in src if q.contains(at)), key=lambda q: q.area); parts = [(q, h) for q, h in src if q.within(whole.buffer(2)) and q is not whole and q.area > 400]
pieces = {'low': [], 'six': [], 'seven': []}
for w in N.ways:
    if w.rail or w.tunnel or w.line.distance(whole) > 1: continue
    for a, b, h0, h1 in zip(w.p, w.p[1:], w.h, w.h[1:]):
        h = min(h0, h1); g = shapely.LineString([a, b]); k = 'seven' if h > 13.1 else 'six' if h > 7.4 else 'low' if max(h0, h1) > .3 else None
        if k: pieces[k].append(g.buffer(w.width/2+(1.5 if k == 'seven' else .7), quad_segs=3))
low, six, seven = (shapely.union_all(pieces[k]) for k in ('low', 'six', 'seven'))
first = whole.difference(low).buffer(-.6).buffer(.6)
upper = shapely.union_all([q for q, _ in parts]).buffer(3)
second = shapely.union_all([shapely.Polygon(p.exterior) for p in polys(shapely.union_all([seven, upper]).buffer(3).buffer(-3))]).intersection(whole).difference(shapely.union_all([six, low])).buffer(-1).buffer(1)
R['cbs_1'], R['cbs_2'] = plain(first, 120), plain(second, 120)
halls = [(q.difference(seven.buffer(.6)).difference(six), h) for q, h in parts]; R['cbs_3'] = [r for g, h in halls for r in plain(g, 200)]
# Where nothing drives on the sixth floor: platforms.
free = first.difference(second.buffer(5)).difference(six.buffer(1)).buffer(-4).buffer(4); R['cbs_p'] = plain(free, 500)
# Rows of canopies over the bays, along the building.
D = np.array([np.cos(.319), np.sin(.319)]); O = np.array([-1020., 1575.]); lane = lambda u0, u1, v0, v1: shapely.Polygon([O+D*u+np.array([-D[1], D[0]])*v for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))])
R['cbs_c'] = [r for v in np.arange(-60, 80, 15.5) for a in polys(free.buffer(-2.2)) for r in plain(lane(-150, 150, v, v+5).intersection(a), 90)]
road = shapely.union_all([p for g in pickle.load(open(C+'roads.pkl', 'rb')) for p in polys(g)])
pod = shapely.Polygon(R['shalom_pod']); R['shalom_cut'] = plain(pod.difference(road.buffer(.6)).buffer(-1).buffer(1), 40)
FP['replaces']['central-bus-station'] = [[-985, 1589]]+[[round(p.x, 1), round(p.y, 1)] for p in (q.representative_point() for q, _ in parts)]
json.dump(FP, open(path, 'w'), separators=(',', ':'))
for k in ('cbs_1', 'cbs_2', 'cbs_3', 'cbs_p', 'cbs_c', 'shalom_cut'): print(k, [round(shapely.Polygon(r).area) for r in R[k]], [len(r) for r in R[k]])
print([(round(q.area), round(h, 1)) for q, h in parts])
if os.environ.get('PLOT'):
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    f, a = plt.subplots(figsize=(12, 14))
    for k, c in (('cbs_1', '#ccc'), ('cbs_2', '#99b'), ('cbs_3', '#557'), ('cbs_p', '#da6'), ('cbs_c', '#fff')):
        for r in R[k]: a.fill(*np.array(r).T, color=c, alpha=.8)
    for g, c in ((six, 'm'), (seven, 'r'), (low, 'g')):
        for p in polys(g): a.plot(*np.array(p.exterior.coords).T, color=c, lw=.8)
    a.set_xlim(-1140, -840); a.set_ylim(1790, 1455); a.set_aspect('equal'); f.savefig(os.environ['PLOT'], dpi=70, bbox_inches='tight')
