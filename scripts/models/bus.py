"""12 m low-floor electric city bus, after the BYD K9 / Yutong E12 family that Dan and Egged run: 12.0 x 2.55 x 3.35 m.
Front axle 2.75 m behind the nose, wheelbase 5.95 m, three double doors on the right side (+z). Body paint is part 1, white."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shell import *
import tram as T

PAINT, BLACK, GLAZE, SEAM = 'ffffff', '0c0e11', '10161c', 'b9bcc0'
SEC = [(.30, 1.235, .13), (.42, 1.265, .05), (.62, 1.275, .01), (.86, 1.275, 0), (1.06, 1.275, .02), (1.30, 1.275, .045), (1.7, 1.272, .09), (2.1, 1.268, .14), (2.5, 1.262, .20),
       (2.74, 1.255, .25), (2.90, 1.235, .30), (3.02, 1.175, .40), (3.10, 1.05, .56), (3.14, .80, .80), (3.16, 0, 1.3)]
Y = [s[0] for s in SEC]
N, R = 6.0, -5.93
FW, RW, WR = 3.25, -2.70, .48
B0, B1 = 1.16, 2.72                                        # window band
def rows(a, b): return [a]+[y for y in Y if a+.01 < y < b-.01]+[b]
RIGHT, LEFT = (1,), (-1,)

def pane(m, b, x0, x1, y0, y1, side, frame=.035):
    patch(m, b, [x0+frame, x1-frame], [y0+frame, y1-frame], GLAZE, GLASS, 0, side)
    for a, z in ((x0, x0+frame), (x1-frame, x1)): patch(m, b, [a, z], [y0, y1], BLACK, FIXED, 0, side)
    for a, z in ((y0, y0+frame), (y1-frame, y1)): patch(m, b, [x0+frame, x1-frame], [a, z], BLACK, FIXED, 0, side)

def door(m, b, x0, x1):
    c = (x0+x1)/2; y0, y1 = .36, B1; f = .06
    patch(m, b, [x0, x0+f], [y0, y1], BLACK, FIXED, 0, RIGHT); patch(m, b, [x1-f, x1], [y0, y1], BLACK, FIXED, 0, RIGHT)
    patch(m, b, [x0+f, x1-f], [y1-.22, y1], BLACK, FIXED, 0, RIGHT); patch(m, b, [x0+f, x1-f], [y0, y0+.08], '55595d', FIXED, 0, RIGHT)
    for a, z in ((x0+f, c-.012), (c+.012, x1-f)):
        for p, q in ((a, a+.05), (z-.05, z)): patch(m, b, [p, q], [y0+.08, y1-.22], '202327', FIXED, 0, RIGHT)
        patch(m, b, [a+.05, z-.05], [y0+.08, .56], '202327', FIXED, 0, RIGHT); patch(m, b, [a+.05, z-.05], [.56, y1-.22], GLAZE, GLASS, 0, RIGHT)
        gx = z-.10 if a < c-.2 else a+.10
        T.rect(m, b, gx-.016, gx+.016, 1.0, 1.65, 'd8ad22', d=.02, sides=RIGHT)
    patch(m, b, [c-.012, c+.012], [y0+.08, y1-.22], '000000', FIXED, 0, RIGHT)

def arch(m, b, cx, side, top):
    """Painted wall between the sill and `top` with a round wheel opening, plus its dark liner."""
    r, n, s = .60, 10, side[0]
    pts = [(cx-r*cos(pi*i/n), max(.30, WR+r*sin(pi*i/n)-.0)) for i in range(n+1)]
    pts[0] = (cx-r, .30); pts[-1] = (cx+r, .30)
    P = lambda x, y, d=0: mirror(b.lift(x, y, d), s)
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        nn = [mirror(b.normal(x, y), s) for x, y in ((x0,y0),(x1,y1),(x1,top),(x0,top))]
        q = [P(x0,y0), P(x1,y1), P(x1,top), P(x0,top)]
        if s < 0: q, nn = q[::-1], nn[::-1]
        m.poly(q, PAINT, TINT, nn)
        m.facing([P(x0,y0), P(x1,y1), add(P(x1,y1), (0,0,-s*.42)), add(P(x0,y0), (0,0,-s*.42))], (cx-(x0+x1)/2, WR-(y0+y1)/2-.01, 0), '0a0b0c')
        a = lambda x, y, k: (cx+(x-cx)*k, .30 if y <= .301 else WR+(y-WR)*k)    # black arch lip
        u, v = a(x0,y0,1.09), a(x1,y1,1.09)
        if y0 > .31 or y1 > .31: m.facing([P(x0,y0,.012), P(x1,y1,.012), P(*v,.012), P(*u,.012)], (0,0,s), '1a1c1f')
    m.facing([(cx-r,.30,s*.84),(cx+r,.30,s*.84),(cx+r,1.1,s*.84),(cx-r,1.1,s*.84)], (0,0,s), '0a0b0c')

def wheel(m, x, s, dual=False):
    z0, z1 = s*.93, s*1.215; n = 18
    m.tube((x,WR,z0), (x,WR,z1-s*.03), WR, '17181a', n=n, caps=(False,False))
    m.tube((x,WR,z1-s*.03), (x,WR,z1), WR, '1d1f21', n=n, r1=WR-.04, caps=(False,False))
    ax = 'z' if s > 0 else '-z'
    m.disc((x,WR,z1), WR-.04, ax, '232527', n=n, r0=.30)
    m.disc((x,WR,z1-s*(.02 if not dual else .09)), .30, ax, 'b7bcc0', n=n, r0=.12)
    if dual: m.tube((x,WR,z1-s*.09), (x,WR,z1), .30, '8b9094', n=n, caps=(False,False))
    m.tube((x,WR,z1-s*.1), (x,WR,z1+s*(.015 if not dual else -.02)), .13, '8f9599', n=8)
    for i in range(8):
        a = i*pi/4; u, v = .21*cos(a), .21*sin(a); zz = z1-s*(.012 if not dual else .082)
        m.disc((x+u,WR+v,zz), .032, ax, '4b5054', n=5)

def bus():
    m = Mesh(); b = Body(SEC, R, N, .62, 3.2)
    off = [(.30,.80),(.86,.72),(1.30,.72),(2.74,.95),(2.90,1.02),(3.02,1.12),(3.10,1.2),(3.14,1.3),(3.16,1.45)]
    F = Front(b, off); fs = [0,.2,.42,.60,.76,.88,1.0]
    F.panel(m, fs, [.30,.42,.62,.86,1.06,1.18], PAINT, TINT)
    F.panel(m, [0,.2,.42,.60,.76,.86], [1.22,1.30,1.7,2.1,2.46], (*lin('0d1318'), .80), GLASS); F.panel(m, [.90,.96], [1.22,1.30,1.7,2.1,2.46], (*lin('0d1318'), .80), GLASS)
    F.panel(m, [0,.2,.42,.60,.76,.88,1.0], [1.18,1.22], BLACK, FIXED); F.panel(m, [.86,.90], [1.22,1.30,1.7,2.1,2.46], BLACK, FIXED); F.panel(m, [.96,1.0], [1.22,1.30,1.7,2.1,2.46], BLACK, FIXED)
    F.panel(m, fs, [2.46,2.5,2.74,2.84], BLACK, FIXED)
    F.panel(m, fs, [2.84,2.90,3.02,3.10,3.14,3.16], PAINT, TINT)
    # lamps, bumper split, plate, grille line
    F.panel(m, [.40,.60,.76,.90], [.66,.86], BLACK, FIXED, .012)
    F.panel(m, [.60,.70], [.70,.82], 'ffffff', HEAD, .024); F.panel(m, [.74,.82], [.70,.82], 'ffffff', HEAD, .024)
    F.panel(m, [.44,.56], [.745,.775], '6f767c', FIXED, .022)
    F.panel(m, [0,.2,.42,.60,.76,.9], [.30,.40], '1a1c1f', FIXED, .010); F.panel(m, [0,.2,.4], [.655,.67], SEAM, FIXED, .008)
    x = N-SEC[1][2]+.03; m.facing([(x,.45,-.26),(x,.45,.26),(x,.57,.26),(x,.57,-.26)], (1,0,0), 'e7b416')
    # wipers
    for f0, f1 in ((.05,.42),(-.30,.08)):
        def P(f, y): p = F.p(abs(f), y, .035)[0]; return (p[0], p[1], p[2]*(1 if f >= 0 else -1))
        m.tube(P(f0,1.26), P(f1,1.62), .014, '050505', n=3, caps=(False,False))
    fz = lambda z: F.p(0, 2.6)[0][0]-.035*(z/.9)**2+.016
    def sign(z0, z1, y0, y1): m.facing([(fz(z0)-(y0-2.6)*.25,y0,z0),(fz(z1)-(y0-2.6)*.25,y0,z1),(fz(z1)-(y1-2.6)*.25,y1,z1),(fz(z0)-(y1-2.6)*.25,y1,z0)], (1,0,0), 'ff9a2e', DISPLAY)
    for u0, u1, v0, v1 in lettering(1.0, .16, 'תל אביב'): sign(-.5+u0, -.5+u1, 2.54+v0, 2.54+v1)

    # side walls. Both sides: sill to window line with wheel arches, then glazing, then the painted cantrail.
    e = lambda y: F.edge(y); st = lambda y: min(b.start(y), e(y)-.02)
    X1 = 5.22                                               # flat wall ends here
    doors = [(4.00, 5.20), (-1.78, -.52), (-5.05, -3.95)]
    for side in (LEFT, RIGHT):
        cut = {X1, R, FW-.6, FW+.6, RW-.6, RW+.6}
        ds = doors if side == RIGHT else []
        for d in ds: cut |= set(d)
        xs = sorted(cut)
        for a, z in zip(xs, xs[1:]):
            c = (a+z)/2
            if any(d[0] < c < d[1] for d in ds): continue
            if abs(c-FW) < .6 or abs(c-RW) < .6: arch(m, b, FW if abs(c-FW) < .6 else RW, side, B0)
            else: patch(m, b, [a, z], rows(.30, B0), PAINT, TINT, 0, side)
        for d in ds: patch(m, b, list(d), [.30,.36], '1a1c1f', FIXED, 0, side)
        patch(m, b, [X1, st, e], rows(.30, 1.18), PAINT, TINT, 0, side); patch(m, b, [X1, st, e], [1.18,1.30,1.7,2.1,2.5,2.84], BLACK, FIXED, 0, side)
        patch(m, b, [X1+.05, lambda y: min(st(y), e(y)-.12)], [1.30,1.7,2.1,2.46], (*lin('0d1318'), .80), GLASS, .006, side)
        up = [2.72,2.74,2.84,2.90,3.02,3.10,3.14,3.16]
        patch(m, b, [R, 4.4], up[1:], PAINT, TINT, 0, side); patch(m, b, [4.4, st, e], [2.84,2.90,3.02,3.10,3.14,3.16], PAINT, TINT, 0, side)
        patch(m, b, [4.4, X1], [B1,2.84], BLACK, FIXED, 0, side); patch(m, b, [R, 4.4], [B1,2.74], BLACK, FIXED, 0, side)
        # panes between fixed posts
        posts = [R, -5.05, -3.95, -2.86, -1.78, -.52, .62, 1.76, 2.90, 4.00, 5.22] if side == RIGHT else [R, -5.05, -3.95, -2.86, -1.78, -.62, .55, 1.70, 2.85, 4.00, 5.22]
        for a, z in zip(posts, posts[1:]):
            if any(abs(a-d[0]) < .01 for d in ds): door(m, b, *next(d for d in ds if abs(a-d[0]) < .01)); continue
            if a == R: patch(m, b, [a, z], [B0, B1], BLACK, FIXED, 0, side); continue
            pane(m, b, a, z, B0, B1, side)
            if side == LEFT or z < 3.5: T.rect(m, b, a+.06, z-.06, 2.30, 2.318, '2a2e32', d=.008, sides=side)
        # trim: lower seam, flaps, vents, lamps
        for a, z in (((RW+.68, FW-.68),) if side == LEFT else ((-.46, FW-.68),)):
            T.rect(m, b, a, z, .50, .512, SEAM, TINT, .006, side)
            for q in range(1, 4): x = a+(z-a)*q/4; T.rect(m, b, x, x+.012, .32, 1.10, SEAM, TINT, .006, side)
        for x in (2.2, .3): T.rect(m, b, x, x+.10, .56, .60, 'e8891a', d=.012, sides=side)
        if side == LEFT:
            for i in range(6): T.rect(m, b, -5.55, -4.75, .62+i*.075, .655+i*.075, '2b2e31', d=.010, sides=side)
            T.rect(m, b, -4.4, -3.7, .55, 1.05, SEAM, TINT, .006, side); T.rect(m, b, -4.386, -3.714, .564, 1.036, PAINT, TINT, .009, side)
        for x in (4.05, -.2): T.rect(m, b, x, x+.012, 2.90, 3.0, SEAM, TINT, .006, side)
    # side display above the pane behind the front door
    T.rect(m, b, 1.86, 2.84, 2.41, 2.62, '050505', d=.012, sides=RIGHT)
    for u0, u1, v0, v1 in lettering(.8, .12, 'תל אביב'): T.rect(m, b, 2.76-u1, 2.76-u0, 2.455+v0, 2.455+v1, 'ff9a2e', DISPLAY, .02, RIGHT)
    # rear face
    rw = lambda y: b.at(y)[0]
    def back(y0, y1, z0, z1, col, part, d=0.): m.facing([(R-d,y0,z0),(R-d,y0,z1),(R-d,y1,z1),(R-d,y1,z0)], (-1,0,0), col, part)
    for lo, hi in zip(Y, Y[1:]):
        for s in (-1, 1): m.facing([(R,lo,0),(R,lo,s*rw(lo)),(R,hi,s*rw(hi)),(R,hi,0)], (-1,0,0), PAINT, TINT)
    back(1.72, 2.72, -1.08, 1.08, BLACK, FIXED, .010); back(1.80, 2.42, -1.0, 1.0, GLAZE, GLASS, .016)
    for u0, u1, v0, v1 in lettering(.6, .13, 'תל אביב'): back(2.51+v0, 2.51+v1, .3-u1, .3-u0, 'ff9a2e', DISPLAY, .018)
    back(.62, 1.50, -.82, .82, SEAM, TINT, .008); back(.635, 1.485, -.805, .805, PAINT, TINT, .012)
    for i in range(7): back(.78+i*.085, .82+i*.085, -.66, .66, '2b2e31', FIXED, .016)
    back(.32, .48, -1.18, 1.18, '1a1c1f', FIXED, .010); back(.50, .60, -.26, .26, 'e7b416', FIXED, .012)
    for s in (-1, 1):
        a, z = sorted((s*.98, s*1.17)); back(.72, 1.42, a, z, '1c0c0c', FIXED, .010); back(.76, .98, a+.02, z-.02, 'ff2418', TAIL, .018); back(1.18, 1.38, a+.02, z-.02, 'ff2418', TAIL, .018); back(1.02, 1.14, a+.02, z-.02, 'e8891a', FIXED, .018)
    # roof: painted side fairings, battery packs, air conditioning
    rr = [roundrect(-5.72, 5.02, -1.19, 1.19, .34, 3.02), roundrect(-5.62, 4.72, -1.13, 1.13, .32, 3.16), roundrect(-5.46, 4.34, -1.02, 1.02, .28, 3.30),
          roundrect(-5.36, 4.18, -.94, .94, .24, 3.34), roundrect(-5.28, 4.08, -.86, .86, .20, 3.33), roundrect(-5.26, 4.06, -.84, .84, .20, 3.16)]
    for A, B in zip(rr, rr[1:]):
        n = len(A)
        for i in range(n):
            j = (i+1) % n
            m.quad(A[j], A[i], B[i], B[j], PAINT, TINT)
    m.quad((-5.26,3.17,.86),(4.05,3.17,.86),(4.05,3.17,-.86),(-5.26,3.17,-.86), '5e6468')
    for x in (2.62, 1.30, -.02):
        m.pod(x-.60, x+.60, 3.17, 3.36, -.70, .70, 'd4d8da', c=.05)
        for z in (-.42, -.14, .14, .42): m.box(x-.46, x+.46, 3.36, 3.378, z-.03, z+.03, 'aeb4b8', skip='d')
    m.pod(-3.25, -.95, 3.17, 3.42, -.74, .74, 'eceeef', c=.08)
    for x in (-2.78, -2.10, -1.42):
        m.disc((x,3.426,0), .29, 'y', '24272a', n=14); m.disc((x,3.44,0), .31, 'y', '9ca2a6', n=14, r0=.27); m.disc((x,3.44,0), .08, 'y', '8d9296', n=6)
        for i in range(5):
            a = i*2*pi/5; u, v = cos(a), sin(a)
            m.facing([(x+.08*u-.02*v,3.433,.08*v+.02*u),(x+.27*u-.05*v,3.433,.27*v+.05*u),(x+.27*u+.03*v,3.433,.27*v-.03*u),(x+.08*u+.02*v,3.433,.08*v-.02*u)], (0,1,0), '565b5f')
    for s in (-1, 1):
        for i in range(8): m.box(-3.1+i*.27, -2.95+i*.27, 3.42, 3.432, s*.52-.09, s*.52+.09, '8b9195', skip='d')
    m.pod(-5.15, -3.60, 3.17, 3.33, -.62, .62, 'c9cdd0', c=.05)
    for i in range(5): m.box(-4.95+i*.28, -4.80+i*.28, 3.33, 3.345, -.48, .48, '7f858a', skip='d')
    m.pod(3.30, 3.66, 3.17, 3.30, -.22, .22, 'eceeef', c=.04)
    # mirrors on swan-neck arms
    for s in (-1, 1):
        m.tube((5.62,2.66,s*1.12), (6.02,2.60,s*1.38), .026, '1a1c1f', n=4, caps=(False,False)); m.tube((6.02,2.60,s*1.38), (6.02,2.42,s*1.40), .026, '1a1c1f', n=4, caps=(False,False))
        z0, z1 = sorted((s*1.30, s*1.52)); m.box(5.96, 6.08, 2.02, 2.44, z0, z1, '16181b'); m.box(5.952, 5.96, 2.05, 2.41, z0+.02, z1-.02, '9db0bd', skip='rudbf')
    for s in (-1, 1): wheel(m, FW, s); wheel(m, RW, s, True)
    m.box(R+.1, 5.4, .20, .32, -1.0, 1.0, '0e0f11', skip='u')
    # inside
    y0, y1 = .39, 2.76
    m.quad((R+.05,y0,1.2),(5.5,y0,1.2),(5.5,y0,-1.2),(R+.05,y0,-1.2), '6e757b', INSIDE); m.quad((R+.05,y1,-1.2),(5.3,y1,-1.2),(5.3,y1,1.2),(R+.05,y1,1.2), 'd9dcdd', INSIDE)
    for s in (-1, 1):
        m.facing([(R+.1,y1-.012,s*.62),(5.0,y1-.012,s*.62),(5.0,y1-.012,s*.82),(R+.1,y1-.012,s*.82)], (0,-1,0), 'ffffff', INSIDE)
        xs = [R+.05]+([v for d in sorted(doors) for v in d] if s > 0 else [])+[5.3]
        for a, z in zip(xs[::2], xs[1::2]): m.facing([(a,y0,s*1.2),(z,y0,s*1.2),(z,B0+.03,s*1.23),(a,B0+.03,s*1.23)], (0,0,-s), 'c3c7c9', INSIDE)
    def seat(x, s, h=0.):
        z0, z1 = sorted((s*.36, s*1.17)); m.box(x, x+.44, .74+h, .86+h, z0, z1, '22406f', INSIDE, skip='d', top='3566ad'); m.box(x-.07, x+.01, .82+h, 1.44+h, z0, z1, '22406f', INSIDE, skip='d', top='5f8fd0')
        m.box(x+.1, x+.3, y0, .74+h, z0+.2, z1-.2, '4a5056', INSIDE, skip='du')
    for x in (-3.4, -2.6, -.5+.0, .4, 1.2, 2.0, 2.9): seat(x, -1, .22 if x < -2 or x > 2.5 else 0)
    for x in (-3.35, -2.5, .35, 1.15, 2.0): seat(x, 1, .22 if x < -2 or x > 2.5 else 0)
    for z in (-1, 1): seat(-5.7, z, .3)
    for x, z in ((-1.85,.42),(-.45,.42),(3.9,.42),(-3.85,.40),(1.0,-.34),(-1.2,-.34),(2.7,-.34),(3.9,-.34)): m.tube((x,y0,z),(x,y1,z),.02,'e0b22a',INSIDE,n=4,caps=(False,False),smooth=False)
    m.box(5.28, 5.60, y0, 1.18, -1.1, .1, '1f2327', INSIDE, skip='d'); m.box(4.28, 4.38, .9, 1.75, -.92, -.42, '24344f', INSIDE, skip='d'); m.box(4.34, 4.78, .85, .98, -.92, -.42, '24344f', INSIDE, skip='d')
    m.tube((4.55,.98,-.67),(4.52,1.52,-.67),.19,'38506e',INSIDE,n=6,r1=.16); m.tube((4.54,1.54,-.67),(4.54,1.82,-.67),.10,'8a6248',INSIDE,n=6,r1=.09)
    m.box(4.05, 4.09, y0, 2.0, -1.2, -.25, '3a4147', INSIDE, skip='d')
    return m

def far():
    GLAZE = (*lin('12181e'), 1.0)
    m = Mesh(); ring = [(.30,1.25),(1.16,1.275),(2.74,1.255),(3.02,1.17),(3.14,.8)]; X = 5.5
    T.strip(m, [-6, X], ring, PAINT, TINT)
    for s in (-1, 1):
        m.facing([(-6,B0,s*1.285),(X,B0,s*1.285),(X,B1,s*1.27),(-6,B1,s*1.27)], (0,0,s), BLACK)
        for a, z in ((-5.0,-2.9),(-2.8,-.55),(-.45,1.7),(1.8,3.9)): m.facing([(a,B0+.05,s*1.295),(z,B0+.05,s*1.295),(z,B1-.05,s*1.28),(a,B1-.05,s*1.28)], (0,0,s), GLAZE, GLASS)
        for x in (FW, RW): m.disc((x,WR,s*1.29), WR-.02, 'z' if s > 0 else '-z', '101113', n=8); m.disc((x,WR,s*1.30), .26, 'z' if s > 0 else '-z', '9da2a6', n=6)
    for a, z in ((4.0,5.2),(-1.78,-.52),(-5.05,-3.95)): m.facing([(a,.36,1.30),(z,.36,1.30),(z,2.6,1.30),(a,2.6,1.30)], (0,0,1), '1a1d21')
    for a, z in ((4.0,5.2),(-1.78,-.52),(-5.05,-3.95)):        # the glass of the two door leaves, so the doors glow like the full model's
        c = (a+z)/2
        for u, v in ((a+.08, c-.05), (c+.05, z-.08)): m.facing([(u,.5,1.31),(v,.5,1.31),(v,2.5,1.31),(u,2.5,1.31)], (0,0,1), GLAZE, GLASS)
    g = lambda y, w, k: [(X,y,w),(6-k-.12,y,w*.8),(6-k,y,0)]
    G = [g(.30,1.25,.12), g(1.18,1.275,.02), g(2.46,1.262,.20), g(2.84,1.24,.28), g(3.14,.8,.6)]
    for r, (lo, hi) in enumerate(zip(G, G[1:])):
        col, part = [(PAINT,TINT),((*lin('0d1318'),1.0),GLASS),(BLACK,FIXED),(PAINT,TINT)][r]
        for i in range(2):
            for s in (-1, 1): m.facing([mirror(p, s) for p in (lo[i],lo[i+1],hi[i+1],hi[i])], (1,.3,s*(.8 if i == 0 else .05)), col, part)
    for s in (-1, 1): m.facing([mirror(p, s) for p in G[-1]]+[(X,3.14,0)], (0,1,0), PAINT, TINT)
    for s in (-1, 1): m.facing([(5.93,.68,s*.62),(5.90,.68,s*1.0),(5.90,.84,s*1.0),(5.95,.84,s*.62)], (1,0,0), 'ffffff', HEAD)
    m.facing([(5.80,2.54,-.8),(5.80,2.54,.8),(5.76,2.72,.8),(5.76,2.72,-.8)], (1,0,0), 'ff9a2e', DISPLAY)
    for (y0, w0), (y1, w1) in zip(ring, ring[1:]): m.facing([(-6,y0,-w0),(-6,y0,w0),(-6,y1,w1),(-6,y1,-w1)], (-1,0,0), PAINT, TINT)
    m.facing([(-6.01,1.72,-1.05),(-6.01,1.72,1.05),(-6.01,2.7,1.05),(-6.01,2.7,-1.05)], (-1,0,0), BLACK)
    for s in (-1, 1): m.facing([(-6.01,.74,s*.97),(-6.01,.74,s*1.17),(-6.01,1.4,s*1.17),(-6.01,1.4,s*.97)], (-1,0,0), 'ff2418', TAIL)
    m.pod(-5.55, 4.7, 3.0, 3.33, -1.08, 1.08, PAINT, TINT, c=.12, top=PAINT)
    for x0, x1, c in ((-5.15,-3.6,'c9cdd0'),(-3.25,-.95,'eceeef'),(-.6,3.2,'c4c9cc')): m.facing([(x0,3.35,.72),(x1,3.35,.72),(x1,3.35,-.72),(x0,3.35,-.72)], (0,1,0), c)
    for x in (-2.78,-2.1,-1.42): m.facing([(x-.24,3.37,.24),(x+.24,3.37,.24),(x+.24,3.37,-.24),(x-.24,3.37,-.24)], (0,1,0), '34383b')
    return m

if __name__ == '__main__':
    for name, mesh in (('bus', bus()), ('bus-far', far())): mesh.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', name+'.glb'), name)
