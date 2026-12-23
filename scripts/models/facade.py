"""Building helpers on top of kit.py: floor-by-floor walls, window bands, piers, roofs, rounded towers.
Plans are rings of (x, z) in map metres. Rings run in kit order, so a wall from ring[i] to ring[i+1] faces out."""
from kit import *

def lerp2(a, b, t): return (a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t)
def dist(a, b): return hypot(b[0]-a[0], b[1]-a[1])
def outward(a, b):
    L = dist(a, b) or 1; return ((b[1]-a[1])/L, -(b[0]-a[0])/L)
def rect(cx, cz, w, d, ang=0):
    """Rectangle turned by ang, x toward z."""
    c, s = cos(ang), sin(ang)
    return ccw([(cx+u*c-v*s, cz+u*s+v*c) for u, v in ((-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2))])
def circle(cx, cz, r, n=24, a0=0, rz=None):
    return ccw([(cx+r*cos(a0+2*pi*i/n), cz+(rz or r)*sin(a0+2*pi*i/n)) for i in range(n)])
def grow(ring, d):
    """Offset a ring outward by d (inward when negative)."""
    r = ccw(ring); out = []
    for i, p in enumerate(r):
        n0, n1 = outward(r[i-1], p), outward(p, r[(i+1) % len(r)])
        k = 1+n0[0]*n1[0]+n0[1]*n1[1]; k = d/max(k, .35)
        out.append((p[0]+(n0[0]+n1[0])*k, p[1]+(n0[1]+n1[1])*k))
    return out
def scale(ring, k, about=None):
    cx, cz = about or (sum(p[0] for p in ring)/len(ring), sum(p[1] for p in ring)/len(ring))
    return [(cx+(x-cx)*k, cz+(z-cz)*k) for x, z in ring]
class Rng:
    def __init__(self, s): self.s = s
    def __call__(self):
        self.s = (self.s*1103515245+12345) & 0x7fffffff; return self.s/0x7fffffff
    def pick(self, xs): return xs[int(self()*len(xs)) % len(xs)]

def wall(m, a, b, y0, y1, rows, col, glass, lo=.3, hi=.9, seg=1, a1=None, b1=None, na=None, nb=None, rng=None, first=0, part=BAND):
    """One wall: rows of spandrel and window band. a1, b1 lean the wall to another top edge. na, nb smooth a curve."""
    a1, b1 = a1 or a, b1 or b; glass = glass if isinstance(glass, (list, tuple)) else [glass]; H = y1-y0
    def P(t, f):
        p = lerp2(lerp2(a, a1, f), lerp2(b, b1, f), t); return (p[0], y0+H*f, p[1])
    def strip(f0, f1, c, p, k=1):
        for j in range(k):
            t0, t1 = j/k, (j+1)/k
            n = None
            if na:
                u, v = mix(na, nb, t0), mix(na, nb, t1); n = [(v[0],0,v[1]), (u[0],0,u[1]), (u[0],0,u[1]), (v[0],0,v[1])]
            m.quad(P(t1, f0), P(t0, f0), P(t0, f1), P(t1, f1), c(j) if callable(c) else c, p, n)
    f = 0.0
    for i in range(rows):
        if i < first: continue
        g0, g1 = (i+lo)/rows, (i+hi)/rows
        if g0 > f: strip(f, g0, col, FIXED)
        strip(g0, g1, (lambda j: rng.pick(glass)) if rng else glass[0], part, seg); f = g1
    if f < 1: strip(f, 1, col, FIXED)

def pier(m, a, b, t, w, d, y0, y1, col, a1=None, b1=None, cap=False):
    """Vertical rib on a wall at fraction t: front and two cheeks."""
    a1, b1 = a1 or a, b1 or b; L = dist(a, b); n = outward(a, b); h = w/2/L
    def P(tt, k, top):
        p = lerp2(a1, b1, tt) if top else lerp2(a, b, tt); return (p[0]+n[0]*k, y1 if top else y0, p[1]+n[1]*k)
    m.quad(P(t+h,d,0), P(t-h,d,0), P(t-h,d,1), P(t+h,d,1), col)
    m.quad(P(t-h,d,0), P(t-h,0,0), P(t-h,0,1), P(t-h,d,1), col)
    m.quad(P(t+h,0,0), P(t+h,d,0), P(t+h,d,1), P(t+h,0,1), col)
    if cap: m.facing((P(t-h,0,1), P(t-h,d,1), P(t+h,d,1), P(t+h,0,1)), (0,1,0), col)

def normals(ring):
    e = [outward(ring[i], ring[(i+1) % len(ring)]) for i in range(len(ring))]
    return [unit((e[i-1][0]+e[i][0], e[i-1][1]+e[i][1], 0))[:2] for i in range(len(ring))]

def tower(m, ring, y0, y1, rows, col, glass, lo=.3, hi=.9, bay=0, pw=.5, pd=.3, seg=0, smooth=False, top=None, rng=None, ribs=None, y_rib=None, first=0):
    ring = ccw(ring); top = top and ccw(top); n = len(ring); N = normals(ring) if smooth else None
    for i in range(n):
        a, b = ring[i], ring[(i+1) % n]; a1, b1 = (top[i], top[(i+1) % n]) if top else (None, None); L = dist(a, b)
        wall(m, a, b, y0, y1, rows, col, glass, lo, hi, max(1, round(L/seg)) if seg else 1, a1, b1, N and N[i], N and N[(i+1) % n], rng, first)
        if bay:
            k = max(1, round(L/bay))
            for j in range(k+(0 if smooth else 1)):
                t = min(max(j/k, pw/2/L), 1-pw/2/L) if not smooth else (j+.0)/k+1e-6
                pier(m, a, b, t, pw, pd, y0, y_rib or y1, ribs or col, a1, b1)

def roof(m, ring, y, h=1.2, t=.6, col='d8d4ca', deck='b4b0a6', part=FIXED):
    """Parapet standing h above the deck at y, with an open top."""
    ring = ccw(ring); inn = grow(ring, -t); n = len(ring)
    for i in range(n):
        a, b, c, d = ring[i], ring[(i+1) % n], inn[i], inn[(i+1) % n]
        m.quad((b[0],y,b[1]), (a[0],y,a[1]), (a[0],y+h,a[1]), (b[0],y+h,b[1]), col, part)
        m.facing(((a[0],y+h,a[1]), (b[0],y+h,b[1]), (d[0],y+h,d[1]), (c[0],y+h,c[1])), (0,1,0), col, part)
        m.quad((c[0],y,c[1]), (d[0],y,d[1]), (d[0],y+h,d[1]), (c[0],y+h,c[1]), col, part)
    m.cap(inn, y, deck)
def block(m, cx, cz, w, d, y0, y1, ang, col, top=None, part=FIXED):
    m.prism(rect(cx, cz, w, d, ang), y0, y1, col, part, top=top)
def frame(cx, cz, ang):
    """Local (u, y, v) to map: u turned by ang, x toward z."""
    c, s = cos(ang), sin(ang); return lambda u, y, v: (cx+u*c-v*s, y, cz+u*s+v*c)
def revolve(m, cx, cz, prof, col, n=16, part=FIXED, smooth=True, a0=0):
    """Surface of revolution from (radius, y) pairs, bottom to top; colour may be a list, one per strip."""
    for k, ((r0, y0), (r1, y1)) in enumerate(zip(prof, prof[1:])):
        c = col[k] if isinstance(col, list) else col; s = unit((y1-y0, r0-r1, 0))
        for i in range(n):
            a, b = a0+2*pi*i/n, a0+2*pi*(i+1)/n
            P = lambda r, y, t: (cx+r*cos(t), y, cz+r*sin(t)); Q = lambda t: (s[0]*cos(t), s[1], s[0]*sin(t))
            m.quad(P(r0,y0,b), P(r0,y0,a), P(r1,y1,a), P(r1,y1,b), c, part, [Q(b),Q(a),Q(a),Q(b)] if smooth else None)
def dome(m, cx, cz, r, y, h, col, n=16, k=5, a0=0):
    revolve(m, cx, cz, [(r*cos(pi/2*i/k), y+h*sin(pi/2*i/k)) for i in range(k+1)], col, n, a0=a0)
def clip(pts, f):
    """Keep the part of a polygon where f(p) >= 0."""
    out = []
    for i, p in enumerate(pts):
        q = pts[i-1]; a, b = f(q), f(p)
        if (a < 0) != (b < 0): out.append(tuple(mix(q, p, a/(a-b))))
        if b >= 0: out.append(p)
    return out
def seam(m, y=40.0, tall=8):
    """Cut every tall face at y. The map's height curve bends at 40 m, so a face needs a corner there to bend with it."""
    out = []
    for pts, n, col, part in m.f:
        lo, hi = min(p[1] for p in pts), max(p[1] for p in pts)
        if lo < y-.5 and hi > y+.5 and hi-lo > tall:
            if n:      # carry normals by cutting (point, normal) together
                P = [tuple(p)+tuple(q) for p, q in zip(pts, n)]
                for s in (1, -1):
                    c = clip(P, lambda p: s*(p[1]-y))
                    if len(c) > 2: out.append(([p[:3] for p in c], [p[3:] for p in c], col, part))
            else:
                for s in (1, -1):
                    c = clip([tuple(p) for p in pts], lambda p: s*(p[1]-y))
                    if len(c) > 2: out.append((c, None, col, part))
        else: out.append((pts, n, col, part))
    m.f = out
