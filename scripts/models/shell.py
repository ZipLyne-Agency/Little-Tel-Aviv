"""A vehicle body as one surface: height level by plan outline. Each side runs from the rear along the wall
and round the nose to the centre line, so window bands, the mask and trim are cut exactly on the grid."""
from kit import *

class Body:
    def __init__(self, levels, rear, nose, depth, power):
        # levels: [(y, half width, how far the nose sits back)]
        self.levels, self.rear, self.nose, self.depth, self.power = levels, rear, nose, depth, power
        self.tab = [(y, (w, b)) for y, w, b in levels]
    def at(self, y): return interp(self.tab, y)
    def arc(self, a, y):
        """a from 0 (centre line) to 1 (where the straight wall starts)."""
        w, b = self.at(y); d = min(self.depth, max(.01, self.depth*min(1, w/self.levels[3][1]*1.0)))
        th = (1-a)*pi/2; e = 2/self.power
        return (self.nose-b-d+d*max(0, sin(th))**e, y, w*max(0, cos(th))**e)
    def start(self, y): return self.arc(1, y)[0]
    def on(self, x, y):
        """Point on the right side at a given x and y."""
        w, b = self.at(y)
        if x <= self.start(y): return (x, y, w)
        lo, hi = 0.0, 1.0
        for _ in range(26):
            m = (lo+hi)/2
            if self.arc(m, y)[0] > x: lo = m
            else: hi = m
        return (x, y, self.arc(lo, y)[2])
    def normal(self, x, y):
        e = .03; v = .12 if y < 2.4 else .05; p = self.on(x, y)
        n = cross(sub(self.on(x, y-v), self.on(x, y+v)), sub(self.on(x-e, y), self.on(x+e, y)))
        return unit(n if n[2]+.01*n[1] > 0 else mul(n, -1))
    def lift(self, x, y, d):
        return add(self.on(x, y), mul(self.normal(x, y), d))

def mirror(p, s): return (p[0], p[1], p[2]*s)

def patch(m, body, xs, ys, col, part, d=0.0, sides=(1, -1), smooth=True):
    """Wall panel over sorted x and y stations; xs may be functions of y for slanted edges."""
    P = [[(body.lift(x(y) if callable(x) else x, y, d) if d else body.on(x(y) if callable(x) else x, y)) for x in xs] for y in ys]
    N = [[body.normal(x(y) if callable(x) else x, y) for x in xs] for y in ys] if smooth else None
    grid(m, P, N, col, part, sides)

def grid(m, P, N, col, part, sides=(1, -1)):
    """P[row up][column forward] on the right side; mirrored for the left."""
    for s in sides:
        for j in range(len(P)-1):
            for i in range(len(P[0])-1):
                q = [(j,i),(j,i+1),(j+1,i+1),(j+1,i)]
                if s < 0: q = q[::-1]
                m.poly([mirror(P[a][b], s) for a, b in q], col, part, N and [mirror(N[a][b], s) for a, b in q])

def surf_normals(P):
    R, C = len(P), len(P[0]); N = []
    for j in range(R):
        row = []
        for i in range(C):
            u = sub(P[j][min(C-1,i+1)], P[j][max(0,i-1)]); v = sub(P[min(R-1,j+1)][i], P[max(0,j-1)][i])
            row.append(unit(cross(u, v)))
        N.append(row)
    return N

def narc(body, a, y):
    if body.at(y)[0] < .02: return (0, 1, 0)
    e = .02; ylo, yhi = max(body.levels[0][0], y-e), min(body.levels[-1][0]-.001, y+e)
    n = unit(cross(sub(body.arc(min(1, a+e), y), body.arc(max(0, a-e), y)), sub(body.arc(a, yhi), body.arc(a, ylo))))
    p = body.arc(a, y); out = (p[0]-(body.nose-2.2), .5, p[2]*1.5)
    n = n if dot(n, out) > 0 else mul(n, -1)
    return unit((n[0], n[1], 0)) if a == 0 else n
Body.narc = narc

def find(body, x, y):
    """Arc parameter whose x equals the given x."""
    lo, hi = 0.0, 1.0
    for _ in range(26):
        m = (lo+hi)/2
        if body.arc(m, y)[0] > x: lo = m
        else: hi = m
    return lo

class Front:
    """The nose, from the centre line (f=0) back to a boundary `off` metres behind the tip (f=1)."""
    def __init__(self, body, off): self.b, self.off = body, off
    def p(self, f, y, d=0.0):
        a = f*find(self.b, self.b.nose-interp(self.off, y), y)
        q = self.b.arc(a, y)
        return (add(q, mul(self.b.narc(a, y), d)) if d else q), self.b.narc(a, y)
    def edge(self, y): return self.p(1, y)[0][0]
    def panel(self, m, fs, rows, col, part, d=0.0, sides=(1, -1)):
        """rows: list of y or functions of f."""
        G = [[self.p(f, r(f) if callable(r) else r, d) for f in fs[::-1]] for r in rows]
        grid(m, [[g[0] for g in r] for r in G], [[g[1] for g in r] for r in G], col, part, sides)
