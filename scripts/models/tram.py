"""Tel Aviv Red Line vehicle (CRRC Changchun). 34.78 m over a five-section vehicle, 2.65 m wide.
Section pitches: cab 7.10, door section 7.45, pantograph section 5.68, so 2*7.10 + 2*7.45 + 5.68 = 34.78."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shell import *

CAB, MID, PANTO, BEL, LAP = 7.10, 7.45, 5.68, .35, .175
WHITE, SILVER, BLACK, GLAZE = 'eef0f1', 'a9adb1', '0d0f12', '10161c'
SEAM, VENT, RED, UNDER, BELLOW = '8d9298', '3a3e42', 'b3202a', '15171a', '33362f'
SCREEN = (*lin('0d1318'), .86)      # windscreens are nearly opaque: a driver's cab stays dark at night
BLUE, SLATE = '4f9fd6', '5d6670'
SEC = [(.24, 1.25, .30), (.46, 1.30, .10), (.75, 1.325, .02), (1.0, 1.325, 0), (1.04, 1.325, .005), (1.38, 1.325, .06), (1.7, 1.325, .14), (2.1, 1.325, .28),
       (2.6, 1.325, .50), (2.9, 1.315, .69), (3.1, 1.27, .88), (3.28, 1.17, 1.08), (3.42, 1.0, 1.32), (3.52, .76, 1.62), (3.58, .42, 1.98), (3.6, 0, 2.3)]
Y = [s[0] for s in SEC]
WB, WT = 1.11, 2.57
def rows(a, b): return [a]+[y for y in Y if a+.01 < y < b-.01]+[b]

def body(rear, nose, blunt=False): return Body(SEC, rear, nose, 1.4, 2.5)
def decal(m, b, pts, col, part=FIXED, d=.012, sides=(1, -1), smooth=True):
    for s in sides:
        q = [mirror(b.lift(x, y, d), s) for x, y in pts]
        n = [mirror(b.normal(x, y), s) for x, y in pts]
        if dot(cross(sub(q[1], q[0]), sub(q[2], q[0])), n[0]) < 0: q, n = q[::-1], n[::-1]
        m.poly(q, col, part, n)
def rect(m, b, x0, x1, y0, y1, col, part=FIXED, d=.012, sides=(1, -1)): decal(m, b, [(x0,y0),(x1,y0),(x1,y1),(x0,y1)], col, part, d, sides)
def topz(y):    # half width at a roof height, inverted below
    return interp([(s[0], s[1]) for s in SEC], y)
def rooftop(x, z, d=.012):
    z0 = abs(z)
    for (y0, w0, _), (y1, w1, _) in zip(SEC[8:], SEC[9:]):
        if w1 <= z0 <= w0:
            t = (w0-z0)/(w0-w1); n = unit((0, w0-w1, (y1-y0)*(1 if z >= 0 else -1)))
            return add((x, y0+(y1-y0)*t, z), mul(n, d))
def roofrect(m, x0, x1, z0, z1, col, part=FIXED, d=.012):
    m.facing([rooftop(x0,z0,d), rooftop(x1,z0,d), rooftop(x1,z1,d), rooftop(x0,z1,d)], (0,1,0), col, part)

def louvres(m, b, groups, pitch=.125):
    for x0, n in groups:
        for i in range(n):
            x = x0+i*pitch
            for lo, hi in ((3.07, 3.27),(3.27,3.39)): rect(m, b, x, x+.055, lo, hi, VENT)
def slits(m, xs, zs):
    for x in xs:
        for z in zs: roofrect(m, x, x+.05, z-.11, z+.11, SEAM)
def logo(m, put, k=1.0):
    """Two interlocked open rhombuses, blue and slate. put(points, colour) places 2D points."""
    w = .045
    for s, col in ((1, BLUE), (-1, SLATE)):
        L = [(.11,.16),(-.02,.27),(-.21,.05),(.02,-.17),(.02,-.03)]
        for (ax, ay), (bx, by) in zip(L, L[1:]):
            l = hypot(bx-ax, by-ay); nx, ny = -(by-ay)/l*w/2, (bx-ax)/l*w/2
            put([(s*k*(ax+nx), s*k*(ay+ny)), (s*k*(bx+nx), s*k*(by+ny)), (s*k*(bx-nx), s*k*(by-ny)), (s*k*(ax-nx), s*k*(ay-ny))], col)

def window(m, b, x0, x1, y0, y1, splits=(), frame=.06):
    """Flush black glazing: a ceramic border with panes inside."""
    xs = [x0+frame]+[v for s in splits for v in (s-.03, s+.03)]+[x1-frame]
    ys = rows(y0, y1); ys = [y0, y0+frame]+[y for y in ys[1:-1]]+[y1-frame, y1]
    patch(m, b, [x0, x0+frame], [y0, y1], BLACK, FIXED); patch(m, b, [x1-frame, x1], [y0, y1], BLACK, FIXED)
    patch(m, b, [x0+frame, x1-frame], [y0, y0+frame], BLACK, FIXED); patch(m, b, [x0+frame, x1-frame], [y1-frame, y1], BLACK, FIXED)
    for i in range(0, len(xs), 2): patch(m, b, [xs[i], xs[i+1]], [y0+frame, y1-frame], GLAZE, GLASS)
    for i in range(1, len(xs)-1, 2): patch(m, b, [xs[i], xs[i+1]], [y0+frame, y1-frame], BLACK, FIXED)

def door(m, b, x0, x1, y0=.42, y1=2.6):
    c = (x0+x1)/2; f = .07
    patch(m, b, [x0, x0+f], rows(y0, y1), BLACK, FIXED); patch(m, b, [x1-f, x1], rows(y0, y1), BLACK, FIXED)
    patch(m, b, [x0+f, x1-f], [y1-.14, y1], BLACK, FIXED)
    patch(m, b, [x0+f, x1-f], rows(y0, y0+.10), '4a4e52', FIXED)
    for a, z in ((x0+f, c-.012), (c+.012, x1-f)):
        patch(m, b, [a, a+.075], rows(y0+.10, y1-.14), '1b1e22', FIXED); patch(m, b, [z-.075, z], rows(y0+.10, y1-.14), '1b1e22', FIXED)
        patch(m, b, [a+.075, z-.075], rows(y0+.10, .70), '1b1e22', FIXED)
        patch(m, b, [a+.075, z-.075], rows(.70, y1-.14), GLAZE, GLASS)
        gx = z-.12 if a < c-.2 else a+.12
        rect(m, b, gx-.018, gx+.018, 1.15, 1.75, 'c9a227', d=.02)     # yellow grab rail by the leading edge
    patch(m, b, [c-.012, c+.012], rows(y0+.10, y1-.14), '000000', FIXED)

def wall(m, b, x0, x1, holes):
    """White wall from skirt to cantrail with openings [(x0, x1, y0, y1)] left to other parts."""
    xs = sorted({x0, x1, *(h[0] for h in holes), *(h[1] for h in holes)})
    for a, z in zip(xs, xs[1:]):
        hole = next((h for h in holes if h[0] <= a+1e-6 and z <= h[1]+1e-6), None)
        for lo, hi in ([(Y[0], 2.6)] if not hole else [(Y[0], hole[2]), (hole[3], 2.6)]):
            if hi > lo+1e-6: patch(m, b, [a, z], rows(lo, hi), WHITE, FIXED)

def bellows(m, x, s):
    """Half a gangway bellows from the body end x toward the joint (s = direction), lapping past it."""
    R = [(.34,1.16),(.55,1.27),(2.6,1.27),(2.92,1.25),(3.12,1.19),(3.3,1.05),(3.44,.8),(3.52,.45),(3.54,0)]
    R = [(y, w) for y, w in R]+[(y, -w) for y, w in R[-2::-1]]
    endcap(m, x, s)
    J = BEL+LAP; n = 6; p = J/n
    ring = lambda i: [(x+s*i*p, y+(.035 if y > 2.7 and i % 2 else 0), z*(1.0 if i % 2 else .955)) for y, z in R]
    for i in range(n):
        A, B = ring(i), ring(i+1)
        for k in range(len(R)-1):
            mid = mul(add(A[k], B[k+1]), .5)
            m.facing([A[k], A[k+1], B[k+1], B[k]], (0, (mid[1]-1.9)*.7, mid[2]), BELLOW if i % 2 else '464a42')
    m.box(min(x, x+s*J), max(x, x+s*J), .2, .36, -1.0, 1.0, UNDER, skip='lr')

def endcap(m, x, s):
    R = [(y, w) for y, w, _ in SEC]; I = [(max(.34, y*.985), max(0, w-.16)) for y, w in R]
    for k in range(len(R)-1):
        for t in (-1, 1): m.facing([(x,R[k][0],t*R[k][1]),(x,R[k+1][0],t*R[k+1][1]),(x,I[k+1][0],t*I[k+1][1]),(x,I[k][0],t*I[k][1])], (s,0,0), '24272a')

def under(m, x0, x1, bogie=None):
    m.box(x0, x1, .13, .30, -1.08, 1.08, UNDER, skip='u')
    if bogie is not None:
        for dx in (-.9, .9):
            for s in (-1, 1):
                m.tube((bogie+dx, .3, s*.66), (bogie+dx, .3, s*.80), .3, '4a4c4f', n=10, caps=(False, True))
        for s in (-1, 1): m.box(bogie-1.25, bogie+1.25, .16, .40, s*.98-.09, s*.98+.09, '24272a', skip='u')

FLOOR, LINER, SEAT = '7f868c', 'd9dcdd', '27436e'
def saloon(m, x0, x1, seats, poles, doors=()):
    y0, y1 = .37, 2.78; x0 += .04; x1 -= .04
    m.quad((x0,y0,1.24),(x1,y0,1.24),(x1,y0,-1.24),(x0,y0,-1.24), FLOOR, INSIDE)
    m.quad((x0,y1,-1.24),(x1,y1,-1.24),(x1,y1,1.24),(x0,y1,1.24), LINER, INSIDE)
    for s in (-1, 1):
        m.facing([(x0,y1-.012,s*.80),(x1,y1-.012,s*.80),(x1,y1-.012,s*1.0),(x0,y1-.012,s*1.0)], (0,-1,0), 'ffffff', INSIDE)
        m.facing([(x0,2.5,s*1.27),(x1,2.5,s*1.27),(x1,y1,s*1.22),(x0,y1,s*1.22)], (0,0,-s), LINER, INSIDE)
        xs = [x0]+[v for d in doors for v in d]+[x1]
        for a, b in zip(xs[::2], xs[1::2]): m.facing([(a,y0,s*1.24),(b,y0,s*1.24),(b,1.16,s*1.29),(a,1.16,s*1.29)], (0,0,-s), LINER, INSIDE)
    for x, face, s in seats:       # a pair of seats against the wall
        z0, z1 = sorted((s*.38, s*1.2))
        m.box(min(x, x+face*.46), max(x, x+face*.46), .37, .86, z0, z1, SEAT, INSIDE, skip='d', top='3f66a0')
        a, b = sorted((x-face*.09, x)); m.box(a, b, .80, 1.46, z0, z1, SEAT, INSIDE, skip='d', top='5b82bd')
    for x, z in poles: m.tube((x, .37, z), (x, y1, z), .022, 'c43a35', INSIDE, n=4, caps=(False, False), smooth=False)

def cab():
    m = Mesh(); N = CAB/2; R = -CAB/2+BEL; b = body(R, N)
    off = [(.24,1.02),(1.0,.92),(1.38,.94),(1.7,1.0),(2.1,1.14),(2.6,1.42),(2.9,1.64),(3.1,1.80),(3.28,1.98),(3.42,2.14),(3.52,2.30),(3.58,2.42),(3.6,2.45)]
    F = Front(b, off); W1 = 1.5
    fs = [0,.16,.32,.47,.60,.64,.76,.88,1.0]
    top = lambda f: 2.97-.36*f**4                         # the screen's arched upper edge
    F.panel(m, fs, [.24,.46,.75,1.0], WHITE, FIXED)
    F.panel(m, fs, [1.0,1.04], RED, FIXED)
    F.panel(m, fs, [1.04,1.38], SILVER, FIXED)
    glassrows = [1.38, 1.44]+[(lambda f, t=t: mix(1.44, top(f)-.05, t)) for t in (.22,.45,.70,1.0)]+[top]
    F.panel(m, [0,.16,.32,.47,.60], glassrows[1:-1], SCREEN, GLASS)
    F.panel(m, [.60,.64], glassrows, BLACK, FIXED)
    F.panel(m, [.64,.76,.88,.96], glassrows[1:-1], SCREEN, GLASS)
    F.panel(m, [.96,1.0], glassrows, BLACK, FIXED)
    for r in (glassrows[:2], glassrows[-2:]):
        F.panel(m, [0,.16,.32,.47,.60], r, BLACK, FIXED); F.panel(m, [.64,.76,.88,.96], r, BLACK, FIXED)
    crown = [top, lambda f: max(2.9, top(f)+.004)]+[(lambda f, y=y: max(y, top(f)+.01*(i+1))) for i, y in enumerate((3.1,3.28,3.42,3.52,3.58,3.6))]
    F.panel(m, fs, crown, WHITE, FIXED)
    # lamp housings, with a headlight pair and a tail strip in each
    F.panel(m, [.635,.72,.80,.88,.95], [1.075,1.345], BLACK, FIXED, .012)
    F.panel(m, [.66,.71], [1.115,1.25], 'ffffff', HEAD, .022); F.panel(m, [.735,.785], [1.115,1.25], 'ffffff', HEAD, .022)
    F.panel(m, [.81,.86,.92], [1.17,1.20], '6f767c', FIXED, .022)
    F.panel(m, [.655,.72,.80,.88,.93], [1.285,1.325], 'ff2a1c', TAIL, .022)
    F.panel(m, [.605,.612], [.24,.46,.75,1.0], SEAM, FIXED, .008); F.panel(m, [0,.16,.32,.47,.605], [.60,.615], SEAM, FIXED, .008)
    # destination display behind the top of the screen
    def dot_(u0, u1, y0, y1, col='ff9a2e', d=.012):
        def P(z, y):
            lo, hi = 0.0, .6
            for _ in range(22):
                k = (lo+hi)/2
                if abs(F.p(k, y)[0][2]) < abs(z): lo = k
                else: hi = k
            p, n = F.p(lo, y, d); return (p[0], p[1], abs(p[2])*(1 if z >= 0 else -1))
        m.facing([P(u0,y0), P(u1,y0), P(u1,y1), P(u0,y1)], (1, .3, 0), col, DISPLAY if col[0] == 'f' else FIXED)
    for i in range(6): dot_(-.75+i*.25, -.5+i*.25, 2.60, 2.84, '050505', .006)
    k = .027
    for j, ch in enumerate('R1'):
        for c, r, n in runs(ch):
            z = .66-(j*6+c)*k                               # read from the front: +z is the viewer's left
            dot_(z-n*k, z, 2.82-(r+1)*k, 2.82-r*k)
    for u0, u1, v0, v1 in lettering(.86, .12, 'הקו האדום'): dot_(-.66+u0, -.66+u1, 2.665+v0, 2.665+v1)      # right to left for someone in front
    for a, z in (((.02,1.42),(.40,2.12)),):                 # wiper
        p, q = F.p(a[0], a[1], .035)[0], F.p(z[0], z[1], .035)[0]; m.tube(p, q, .014, '050505', n=3, caps=(False, False))
    def fl(pts, col):
        q = [(F.b.nose-b.at(1.21+y)[1]+.004, 1.21+y, -x) for x, y in pts]; m.facing(q, (1,0,0), col)
    logo(m, fl, .42)
    # walls
    g = [lambda y: b.start(y)]
    e = lambda y: F.edge(y)
    half = lambda y: (F.edge(y)+min(b.start(y), F.edge(y)))/2
    low = [Y[0],.46,.75,1.0,1.04,1.38,1.7,2.1,2.6]
    patch(m, b, [W1, lambda y: min(b.start(y), F.edge(y)-.02), half, e], low, WHITE, FIXED)
    up = [y for y in Y if y >= 2.6]
    patch(m, b, [R, .80, lambda y: max(.81, min(b.start(y), F.edge(y)-.02)), lambda y: max(.82, half(y)), lambda y: max(.83, e(y))], up, WHITE, FIXED)
    WX0 = R+.44
    wall(m, b, R, W1, [(WX0, W1-.02, WB, WT)]); window(m, b, WX0, W1-.02, WB, WT, (-1.35, .05))
    # panel lines, door-free flank, vents, camera, logos
    for x in (1.92, W1-.98, R+.22): rect(m, b, x, x+.014, .26, 1.09 if x < 1.5 else 2.9, SEAM, d=.006)
    rect(m, b, R+.22, W1-.98, .74, .752, SEAM, d=.006); rect(m, b, R, 1.92, 2.93, 2.944, SEAM, d=.006)
    louvres(m, b, [(1.12,3),(.42,4),(-.98,10),(-1.65,4),(-2.8,7)])
    slits(m, [-.95+.22*i for i in range(8)], (-.32, .32)); slits(m, [-2.95, -2.75], (-.4, 0, .4))
    m.pod(-2.35, -1.25, 3.5, 3.66, -.52, .52, 'cfd3d5', c=.05); m.quad((-2.25,3.667,.42),(-1.35,3.667,.42),(-1.35,3.667,-.42),(-2.25,3.667,-.42), '3b3f42')
    for i in range(4): m.box(-2.12+i*.21, -2.05+i*.21, 3.667, 3.69, -.40, .40, '777d81', skip='d')
    for s in (-1, 1):
        m.pod(1.0, 1.28, 3.3, 3.62, s*.72-.09, s*.72+.09, 'd9dcde', c=.04)
        p = b.on(1.72, 2.86); m.tube((p[0], p[1], s*(abs(p[2])-.02)), (p[0], p[1], s*(abs(p[2])+.07)), .07, 'd9dcde', n=8)
    logo(m, lambda p, c: decal(m, b, [(2.18+x, 1.62+y) for x, y in p], c), 1.0)
    logo(m, lambda p, c: decal(m, b, [(1.15+x, 2.74+y*.8) for x, y in p], c), .55)
    rect(m, b, .62, .92, 2.69, 2.79, BLUE)
    for i in range(3): rect(m, b, .66+i*.09, .70+i*.09, 2.71, 2.77, WHITE, d=.016)
    # inside
    saloon(m, R, 1.35, [(-2.5,1,1),(-2.5,1,-1),(-1.3,-1,1),(-1.3,-1,-1),(-1.05,1,1),(-1.05,1,-1),(.4,-1,1),(.4,-1,-1)], [(-1.9,.42),(-1.9,-.42),(-.3,.42),(-.3,-.42)])
    m.box(1.33, 1.38, .37, 2.78, -1.22, 1.22, '4b5157', INSIDE, skip='du')
    m.box(2.15, 2.75, .5, 1.28, -.95, .95, '23272b', INSIDE, skip='d'); m.box(1.6, 1.72, .9, 1.95, -.28, .28, '2c3f5e', INSIDE, skip='d'); m.box(1.6, 2.05, .8, .95, -.28, .28, '2c3f5e', INSIDE, skip='d')
    m.tube((1.86,.95,0),(1.84,1.55,0),.21,'35557d',INSIDE,n=6,r1=.17); m.tube((1.86,1.55,0),(1.86,1.86,0),.11,'8a6248',INSIDE,n=6,r1=.09)
    under(m, R+.1, 2.55, -.5); bellows(m, R, -1)
    return m

def plain(b, x0, x1): return b
def mid():
    m = Mesh(); H = MID/2-BEL; b = body(-H, 40)
    D = [(-2.98,-1.42),(1.42,2.98)]
    wall(m, b, -H, H, [(*D[0],.42,2.6),(-.98,.98,1.17,WT),(*D[1],.42,2.6)])
    patch(m, b, [-H, H], [y for y in Y if y >= 2.6], WHITE, FIXED)
    for d in D: door(m, b, *d)
    window(m, b, -.98, .98, 1.17, WT)
    for s in (-1, 1): rect(m, b, s*1.2-.10, s*1.2+.10, 1.52, 1.74, '1f63b5'); 
    for s in (-1, 1): rect(m, b, s*1.2-.035, s*1.2+.035, 1.57, 1.69, WHITE, d=.018)
    rect(m, b, -.16, .16, .62, .74, 'b8231f')
    rect(m, b, -1.40, 1.40, 1.02, 1.032, SEAM, d=.006); rect(m, b, -H, H, 2.93, 2.944, SEAM, d=.006)
    for x in (-1.2, 1.2-.014): rect(m, b, x, x+.014, .26, 1.0, SEAM, d=.006)
    louvres(m, b, [(-3.05,3),(-2.35,8),(-.85,7),(1.05,11)])
    rect(m, b, .28, .72, 3.08, 3.36, '8a8f93')
    slits(m, [-3.0+.27*i for i in range(7)], (-.62,-.2,.22,.64)); slits(m, [1.25+.27*i for i in range(7)], (-.62,-.2,.22,.64))
    m.pod(-1.0, 1.0, 3.48, 3.68, -.72, .72, 'e3e6e7', c=.07)
    for x in (-.46, .46):
        m.disc((x,3.687,0), .40, 'y', '2a2d30', n=16); m.disc((x,3.70,0), .43, 'y', '9da2a5', n=16, r0=.38); m.disc((x,3.70,0), .10, 'y', '8d9296', n=8)
        for i in range(6):
            a = i*pi/3; u, v = cos(a), sin(a)
            m.facing([(x+.1*u-.03*v,3.695,.1*v+.03*u),(x+.38*u-.07*v,3.695,.38*v+.07*u),(x+.38*u+.03*v,3.695,.38*v-.03*u),(x+.1*u+.03*v,3.695,.1*v-.03*u)], (0,1,0), '5a5f63')
    saloon(m, -H, H, [(-.12,-1,1),(-.12,-1,-1),(.12,1,1),(.12,1,-1)], [(-2.2,0),(2.2,0),(-1.15,.55),(1.15,-.55),(-1.15,-.55),(1.15,.55)], D)
    under(m, -H+.1, H-.1); bellows(m, -H, -1); bellows(m, H, 1)
    return m

def panto():
    m = Mesh(); H = PANTO/2-BEL; b = body(-H, 40)
    wall(m, b, -H, H, [(-1.9,1.9,WB,WT)]); window(m, b, -1.9, 1.9, WB, WT, (0,))
    patch(m, b, [-H, H], [y for y in Y if y >= 2.6], WHITE, FIXED)
    for x in (-2.12, 2.106, -.9, .886): rect(m, b, x, x+.014, .26, 1.0, SEAM, d=.006)
    rect(m, b, -2.12, 2.12, .74, .752, SEAM, d=.006); rect(m, b, -H, H, 2.93, 2.944, SEAM, d=.006)
    logo(m, lambda p, c: decal(m, b, [(-1.45+x, 2.76+y*.8) for x, y in p], c), .55)
    rect(m, b, -1.2, -.72, 2.70, 2.80, SLATE); 
    for i in range(4): rect(m, b, -1.16+i*.11, -1.12+i*.11, 2.72, 2.78, WHITE, d=.016)
    louvres(m, b, [(-2.2,5),(-1.2,6),(.9,8)])
    # pantograph well and raised single-arm pantograph
    m.box(-1.75, 1.55, 3.42, 3.612, -.78, .78, '5b5f61', skip='d', top='4a4d4f')
    for s in (-1, 1): m.box(-1.75, 1.55, 3.42, 3.70, s*.84-.05, s*.84+.05, 'dfe2e3', skip='d')
    roofrect(m, 1.7, 2.35, -.6, .6, 'a5aaad')
    P = 'c02a2c'
    for s in (-1, 1):
        m.box(-1.2, .9, 3.74, 3.81, s*.46-.035, s*.46+.035, P)
        for x in (-1.1, .8): m.tube((x,3.6,s*.46),(x,3.75,s*.46),.06,'7a4a36',n=6,caps=(False,False))
    for x in (-1.17, .87): m.box(x-.035, x+.035, 3.74, 3.81, -.46, .46, P)
    m.box(-1.0, -.5, 3.62, 3.86, -.16, .16, '777c80', skip='d')
    m.tube((-.95,3.82,0),(.72,4.62,0),.055,P,n=6); m.tube((-.8,3.80,.14),(.62,4.48,.05),.022,'8f2022',n=3)
    for s in (-1, 1): m.tube((.72,4.62,s*.06),(-.55,5.44,s*.40),.034,P,n=5)
    m.tube((.72,4.62,-.12),(.72,4.62,.12),.05,'4b4e50',n=6,caps=(True,True))
    for x in (-.72, -.38):
        m.box(x-.035, x+.035, 5.46, 5.51, -.62, .62, '3a3c3e')
        for s in (-1, 1): m.tube((x,5.485,s*.62),(x,5.33,s*.90),.022,'c9ccce',n=4,smooth=False)
    m.box(-.72, -.38, 5.42, 5.46, -.42, -.36, P); m.box(-.72, -.38, 5.42, 5.46, .36, .42, P)
    saloon(m, -H, H, [(-1.75,1,1),(-1.75,1,-1),(-.15,-1,1),(-.15,-1,-1),(.15,1,1),(.15,1,-1),(1.75,-1,1),(1.75,-1,-1)], [(-.95,.4),(.95,-.4),(-.95,-.4),(.95,.4)])
    under(m, -H+.1, H-.1, 0); bellows(m, -H, -1); bellows(m, H, 1)
    return m

FARSEC = [(.24,1.25),(1.05,1.325),(2.62,1.325),(3.1,1.27),(3.45,.92),(3.6,0)]
def strip(m, xs, ring, col, part=FIXED):
    for a, b in zip(xs, xs[1:]):
        for (y0, z0), (y1, z1) in zip(ring, ring[1:]):
            for s in (-1, 1): m.facing([(a,y0,s*z0),(b,y0,s*z0),(b,y1,s*z1),(a,y1,s*z1)], (0, .3 if y0 > 2.5 else 0, s), col, part)
def far(kind):
    GLAZE = (*lin('12181e'), 1.0)                          # no interior in the far version, so its panes are solid
    m = Mesh(); L = dict(cab=CAB, mid=MID, panto=PANTO)[kind]/2; e = L-BEL; front = 1.55 if kind == 'cab' else e
    strip(m, [-e, front], FARSEC, WHITE)
    holes = dict(cab=[(-e+.44,1.48,WB,WT)], mid=[(-2.98,-1.42,.42,2.6),(-.98,.98,1.17,WT),(1.42,2.98,.42,2.6)], panto=[(-1.9,1.9,WB,WT)])[kind]
    for a, b, y0, y1 in holes:
        for s in (-1, 1): m.facing([(a,y0,s*1.335),(b,y0,s*1.335),(b,y1,s*1.335),(a,y1,s*1.335)], (0,0,s), GLAZE, GLASS)
    for s in ((-1,) if kind == 'cab' else (-1, 1)):
        a, b = sorted((s*e, s*L)); strip(m, [a, b], [(.34,1.2),(2.62,1.27),(3.1,1.2),(3.42,.85),(3.54,0)], BELLOW)
    m.box(-e, front, .13, .24, -1.0, 1.0, UNDER, skip='u')
    if kind == 'cab':
        A, W = .62, 1.325
        g = lambda y, w, b0: [(front,y,w), (L-b0-A,y,w*.90), (L-b0,y,w*.44), (L-b0,y,0)]
        R = [g(.24,1.2,.30), g(1.0,W,0), g(1.05,W,0), g(1.38,W,.06), g(2.62,W,.62), g(2.95,1.3,.86), g(3.42,.95,1.15)]
        for r, (lo, hi) in enumerate(zip(R, R[1:])):
            for i in range(3):
                for s in (-1, 1):
                    col, part = {0:(WHITE,0),1:(RED,0),2:(SILVER,0),3:(GLAZE,GLASS),4:(GLAZE,GLASS)}.get(r, (WHITE,0))
                    if i == 0 and r in (1,2,3,4): col, part = WHITE, 0
                    m.facing([mirror(p, s) for p in (lo[i], lo[i+1], hi[i+1], hi[i])], (1 if i else .2, .4, s*(1.5 if i < 2 else .1)), col, part)
        for s in (-1, 1):
            m.facing([mirror(p, s) for p in R[-1]]+[(front,3.6,0)], (0,1,0), WHITE)
            for lo, hi, col, part in ((1.1,1.27,'ffffff',HEAD),(1.28,1.34,'ff2a1c',TAIL)):
                m.facing([(L-.52,lo,s*1.17),(L-.14,lo,s*.78),(L-.16,hi,s*.78),(L-.54,hi,s*1.17)], (1,0,s), col, part)
        m.facing([(L-.70,2.62,-.6),(L-.70,2.62,.6),(L-.82,2.82,.6),(L-.82,2.82,-.6)], (1,0,0), 'ff9a2e', DISPLAY)
        m.facing([(-2.25,3.62,.42),(-1.35,3.62,.42),(-1.35,3.62,-.42),(-2.25,3.62,-.42)], (0,1,0), '3b3f42')
    if kind == 'mid':
        for x in (-.46,.46): m.disc((x,3.63,0), .42, 'y', '34383b', n=8)
    if kind == 'panto':
        m.facing([(-1.75,3.62,.78),(1.55,3.62,.78),(1.55,3.62,-.78),(-1.75,3.62,-.78)], (0,1,0), '4a4d4f')
        P = 'c02a2c'
        m.box(-1.2,.9,3.7,3.8,-.46,.46,P,skip='d')
        for a, b, r in (((-.95,3.8,0),(.72,4.62,0),.06),((.72,4.62,.05),(-.55,5.44,.36),.045),((.72,4.62,-.05),(-.55,5.44,-.36),.045)): m.tube(a, b, r, P, n=3, caps=(False,False))
        m.box(-.73,-.37,5.44,5.5,-.85,.85,'3a3c3e')
    return m

if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models')
    for name, mesh in (('tram-cab', cab()), ('tram-mid', mid()), ('tram-mid-panto', panto()), ('tram-cab-far', far('cab')), ('tram-mid-far', far('mid')), ('tram-mid-panto-far', far('panto'))):
        mesh.save(os.path.join(out, name+'.glb'), name)
