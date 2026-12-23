"""Fills the kerbside parking strips with parked cars: public/data/cars.bin, eight bytes a car (x, z in 40 cm steps from the frame's corner, heading, look).
The strips come from the mapped streets; the cars themselves are scenery. None stands where a bus drives, on rails, in a junction, at a stop or on a crossing."""
import collections, json, math, os, pickle, random
import numpy as np, shapely
from shapely import STRtree
import paths
from net import C, FRAME, net
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data')
N = net(); used = set(json.load(open(C+'osm/used.json'))); H = pickle.load(open(C+'osm/holes.pkl', 'rb')); X0, Z0, X1, Z1 = FRAME.bounds
ways = [w for w in N.ways if not w.rail and not w.tunnel and not w.bridge and w.kind != 'service' and max(w.park) >= 1.75]
arms = collections.Counter(n for w in N.ways if not w.rail for i, n in enumerate(w.nodes) for _ in range(1 if i in (0, len(w.nodes)-1) else 2))
spots = []      # x, z, heading, length, width, lean
rng = random.Random(7)
for w in ways:
    s = w.s; stops = [(s[i], 9 if arms[n] > 2 else 7) for i, n in enumerate(w.nodes) if n >= 0 and (arms[n] > 2 or N.tags.get(n, {}).get('highway') in ('crossing', 'traffic_signals', 'stop', 'bus_stop'))]
    for side, room in enumerate(w.park):
        if room < 1.75: continue
        lean = {4.6: math.pi/2, 4.: math.pi/4}.get(room, 0.); step = 2.75 if lean > 1 else 3.6 if lean else 5.7; d = (w.width/2-room/2)*(1 if side else -1); back = side == 0 and not w.oneway
        block = rng.random(); full = .62+.36*block; at = step
        while at < s[-1]-step*.7:
            here = at+rng.uniform(-.25, .25); at += step if lean else step+rng.uniform(0, .7)
            if rng.random() > full or any(abs(here-q) < r+w.width/2-2 for q, r in stops): continue
            i = min(max(int(np.searchsorted(s, here)), 1), len(s)-1); u = w.p[i]-w.p[i-1]; u = u/(np.hypot(*u) or 1); c = w.p[i-1]+u*(here-s[i-1])
            if abs(np.interp(here, s, w.h)) > .1: continue
            c = c+np.array([-u[1], u[0]])*(d+(0 if lean else rng.uniform(-.06, .06))); a = math.atan2(u[1], u[0])+(math.pi if back else 0)
            a += (lean if (d > 0) != back else -lean) if lean else rng.uniform(-.02, .02)
            if lean and rng.random() < .2: a += math.pi
            spots.append((c[0], c[1], a))
# Car parks: along their mapped aisles, and in rows where no aisle is mapped.
LOT = pickle.load(open(C+'osm/lots.pkl', 'rb')); lots = [q for q, _ in LOT['lot'] if q.area > 160 and FRAME.contains(q)]; AT = STRtree(LOT['aisles']); street = len(spots)
for q in lots:
    full = rng.uniform(.5, .92); room = q.buffer(-.4); box_ = shapely.minimum_rotated_rectangle(q); lines_ = [g for k in AT.query(q, predicate='intersects') for g in shapely.get_parts(LOT['aisles'][k].intersection(q)) if g.geom_type == 'LineString' and g.length > 7]; rows = []
    for g in lines_:
        for d in (5.4, -5.4): o = shapely.offset_curve(g, d); rows += [(np.asarray(x.coords), -1 if d > 0 else 1) for x in shapely.get_parts(o) if x.geom_type == 'LineString' and x.length > 5]
    if not rows:
        r = np.asarray(box_.exterior.coords); a, b, c = (r[0], r[1], r[2]) if math.dist(r[0], r[1]) >= math.dist(r[1], r[2]) else (r[1], r[2], r[3]); u = (b-a)/math.dist(a, b); v = (c-b)/(math.dist(b, c) or 1); W_ = math.dist(b, c)
        rows = [(np.array([a+v*d, b+v*d]), k) for m in np.arange(0, W_, 16.2) for d, k in ((m+2.6, 1), (m+13.4, -1)) if d < W_-2]
    for p, k in rows:
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        for t in np.arange(1.6, s[-1]-1, 2.65):
            if rng.random() > full: continue
            i = min(max(int(np.searchsorted(s, t)), 1), len(s)-1); u = (p[i]-p[i-1])/(s[i]-s[i-1] or 1); c = p[i-1]+u*(t-s[i-1]); spots.append((c[0], c[1], math.atan2(u[1], u[0])+math.pi/2*(1 if rng.random() < .8 else -1)*k+rng.uniform(-.02, .02)))
S = np.array(spots); inlot = np.arange(len(S)) >= street; tall = np.random.default_rng(3).random(len(S)) < .42; L = np.where(tall, 4.6, 4.15)/2; W = np.where(tall, 2.0, 1.9)/2; ca, sa = np.cos(S[:, 2]), np.sin(S[:, 2])
box = shapely.polygons(np.stack([np.column_stack((S[:, 0]+ca*l*L-sa*k*W, S[:, 1]+sa*l*L+ca*k*W)) for l, k in ((1, 1), (1, -1), (-1, -1), (-1, 1))], 1)); keep = shapely.contains_xy(FRAME.buffer(-20), S[:, 0], S[:, 1])
def drop(why, shapes, pred='intersects'):
    i = STRtree(shapes).query(box, predicate=pred)[0]; hit = np.zeros(len(box), bool); hit[i] = True; print(f'  {why}: {int((hit & keep).sum())}'); return hit
print('strips', len(ways), 'spots', len(S))
_, corner = paths.bus_places(FRAME, 3); keep &= ~drop('in the way of a bus', shapely.buffer(shapely.polygons(corner), .22, quad_segs=1))
keep &= ~drop('on rails', np.array([w.line.buffer(2.2) for w in N.ways if w.rail and not w.tunnel]))
keep &= ~drop('over a cutting', np.array(list(shapely.get_parts(H['pit']))))
# Out of every other street's moving lanes, and wholly on a street.
off = lambda w: (w.park[0]-w.park[1])/2
lanes_ = np.array([shapely.offset_curve(w.line, -off(w)).buffer(max(1.2, (w.width-sum(w.park))/2-.3), cap_style='flat') if abs(off(w)) > .1 else w.line.buffer(max(1.2, (w.width-sum(w.park))/2-.3), cap_style='flat') for w in N.ways if not w.rail and not w.tunnel and (w.kind != 'service' or w.id in used)])
keep &= ~drop('in a moving lane', lanes_)
ground = np.array([p for g in pickle.load(open(C+'osm/roads.pkl', 'rb')) for p in shapely.get_parts(g)]); inside = np.zeros(len(box), bool); inside[STRtree(ground).query(shapely.buffer(box, -.3), predicate='within')[0]] = True
hits = lambda shapes, pred: np.bincount(STRtree(shapes).query(box, predicate=pred)[0], minlength=len(box)) > 0
import net as net_; aisle = np.array([g.buffer(2.5) for g in LOT['aisles']]); built = shapely.make_valid(np.array([shapely.Polygon(p) for p in net_.buildings() if len(p) > 2]))
okay = hits(np.array([q.buffer(.3) for q in lots]), 'within') & ~hits(ground, 'intersects') & ~hits(built, 'intersects') & ~hits(aisle, 'intersects'); inside = np.where(inlot, okay, inside); print('  in car parks:', int((okay & inlot & keep).sum()))
print('  off the street:', int((~inside & keep).sum())); keep &= inside
# Never two in one place.
k = np.flatnonzero(keep); i, j = STRtree(box[k]).query(shapely.buffer(box[k], -.05), predicate='intersects'); later = np.zeros(len(k), bool); later[i[(i > j)]] = True; keep[k[later]] = False
# Colours as they are on Israeli streets: mostly white, silver, gray and black.
paint = np.random.default_rng(5).choice(8, len(S), p=[.40, .20, .15, .09, .05, .04, .04, .03]); r = np.flatnonzero(keep)
r = r[np.lexsort((np.floor((S[r, 1]-Z0)/500), np.floor((S[r, 0]-X0)/500)))]
np.column_stack((np.round((S[r, 0]-X0)*2.5), np.round((S[r, 1]-Z0)*2.5), np.round((S[r, 2] % (2*math.pi))/(2*math.pi)*65535), paint[r]+8*tall[r])).astype('<u2').tofile(OUT+'/cars.bin'); print('parked cars', len(r), len(r)*8//1000, 'kB')
