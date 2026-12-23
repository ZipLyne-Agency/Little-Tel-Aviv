"""Tel Aviv landmarks. python3 landmarks.py [name ...] writes public/models/landmarks/*.glb and landmarks.json.
Everything is modelled in map coordinates (x east, z south, metres) and then moved to its own origin, so rotation is always 0.
footprints.json holds the plans (city GIS and Overture) and, per landmark, a point in every map footprint it stands in for."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from facade import *
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', '..', 'public', 'models')
FP = json.load(open(os.path.join(HERE, 'footprints.json'))); R = {k: [tuple(p) for p in v] for k, v in FP['rings'].items()}
STONE, WHITE, CONC, LAWN = 'dcd6c6', 'ecebe6', 'b9b4a8', '6f8f4a'

def azrieli_round(m):
    c = (150.7, -497); ring = circle(*c, 21.7, 24)
    tower(m, ring, 0, 180, 44, 'e2dfd6', ['5f7d95', '587489', '6d8ba2'], .26, .84, bay=3, pw=.75, pd=.28, smooth=True, first=5, rng=Rng(3))
    tower(m, circle(*c, 21.7, 24), 180, 187, 1, 'e2dfd6', '3b4a57', .12, .82, bay=2.4, pw=.6, pd=.28, smooth=True)
    roof(m, circle(*c, 21.9, 24), 187, 1.2, 1, 'efece4', 'c9c5bb')
    m.prism(circle(*c, 12.5, 20), 187, 191, 'e6e3da', smooth=True, top='d9d6cd')
    m.disc((c[0], 191.05, c[1]), 9.5, 'y', '9aa0a0', n=20); m.disc((c[0], 191.1, c[1]), 9, 'y', 'd9d6cd', n=20, r0=8.2)
    for u in (-2.2, 2.2): m.box(c[0]+u-.5, c[0]+u+.5, 191.02, 191.16, c[1]-3.4, c[1]+3.4, 'f4f3ee', skip='d')
    m.box(c[0]-1.8, c[0]+1.8, 191.02, 191.16, c[1]-.5, c[1]+.5, 'f4f3ee', skip='dlr')
def azrieli_triangle(m):
    r = ccw(R['tri']); out = []
    for i, p in enumerate(r):       # the corners are cut
        for q in (r[i-1], r[(i+1) % 3]): out.append(lerp2(p, q, 2.6/dist(p, q)))
    tower(m, out, 0, 162, 42, 'e4e1d8', ['5b7488', '53697c', '6a8599'], .24, .8, bay=2.7, pw=.7, pd=.3, rng=Rng(5))
    tower(m, out, 162, 169, 1, 'e4e1d8', '35424e', .1, .84, bay=1.8, pw=.5, pd=.3)
    roof(m, grow(out, .3), 169, 1, .9, 'efece4', 'c4c0b6')
    c = (165, -425); m.prism(scale(out, .5), 169, 172.5, 'd2cec4', top='bdb9af'); m.disc((c[0], 172.6, c[1]), 7, 'y', '8f9696', n=16)
    m.tube((172, 172, -412), (172, 181, -412), .18, 'c9c9c6', n=4)
def azrieli_square(m):
    r = [(216.2,-478.0),(247.4,-496.2),(228.5,-528.7),(196.6,-510.6)]
    tower(m, r, 0, 146, 37, 'e6e3db', ['5e7a8f', '566f83', '6f8ca1'], .24, .8, bay=2.7, pw=.7, pd=.3, rng=Rng(7))
    tower(m, grow(r, .5), 146, 154, 1, 'e6e3db', '39454f', .08, .9, bay=1.9, pw=.45, pd=.3)
    roof(m, grow(r, .7), 154, 1, 1, 'f0ede6', 'c4c0b6')
    a = 30.2*pi/180; F = frame(222.2, -503.4, a)
    for u, v, w, d, h in ((-6,0,12,20,3.6), (7,-5,9,7,2.4), (7,6,9,7,2.4)): p = F(u,0,v); block(m, p[0], p[2], w, d, 154, 154+h, a, 'c9c5bb', 'aeaaa0')
    m.tube(F(-6,157,0), F(-6,166,0), .18, 'c9c9c6', n=4)
def azrieli_mall(m):
    r = R['mall']; H = 24
    tower(m, r, 0, H, 4, 'ddd7c8', ['60747f', '6b7f89'], .42, .8, seg=14, rng=Rng(9))
    roof(m, grow(r, .4), H, 1.3, .8, 'e9e4d8', 'b7b2a5')
    def patch(ring, y=H+.35, c=LAWN): m.prism(ring, H, y, 'cfc9ba', top=c)
    patch(rect(177, -548, 14, 40, 0)); patch(rect(200, -548, 9, 44, 0)); patch(rect(166, -585, 5, 50, 0)); patch(rect(188, -520, 13, 9, .1))
    c = (190, -583)                              # the ring skylight on the north roof
    revolve(m, *c, [(17, H), (17, H+2.4), (13, H+3)], ['e9e4d8', 'e4e1d8'], 24); m.prism(circle(*c, 13, 24), H, H+2.6, '8fb0bd', BAND, top='9fbcc6')
    revolve(m, *c, [(6, H+2.6), (6, H+4), (0, H+5)], ['d8d4c8', '6f93a3'], 16)
    d = (188, -479)                              # the drum between the towers
    tower(m, circle(*d, 14.5, 24), H, H+13, 3, 'e6e1d5', ['5f7684'], .35, .85, smooth=True)
    revolve(m, *d, [(14.5, H+13), (16.4, H+13.4), (16.4, H+14.4), (12, H+14.4), (12, H+13.2)], 'efebe1', 24)
    m.prism(circle(*d, 12, 24), H+12, H+13.2, 'b9d0d8', BAND, top='a9c3cc'); dome(m, *d, 8, H+13.2, 2.6, '86a8b6', 16, 3)
    patch(circle(222, -462, 13, 14, rz=9)); patch(circle(205, -447, 9, 12, rz=6)); patch(circle(128, -440, 10, 12, rz=8)); patch(circle(128, -416, 7, 10, rz=5))
    for x, z, w, dd, h, a in ((226,-470,13,9,5,.35), (122,-452,12,9,5,.35), (196,-600,9,7,3,0), (168,-560,6,9,3,0)): block(m, x, z, w, dd, H, H+h, a, 'd5cfc0', 'a9a599')
def azrieli_spiral(m):
    """One continuous scroll: the skin winds down from the tip while the plan widens, and each turn stands clear of the one inside it."""
    cx, cz, n, turns = 234, -645.5, 20, 3; a0 = .9; H = 350
    T = lambda f: interp([(0, H), (.25, 343), (.4, 331), (.7, 310), (1, 297), (1.5, 262), (2, 214), (2.5, 148), (3, 78)], f)
    rad = lambda f: interp([(0, 17), (1, 20.5), (2, 25), (3, 30)], f)
    P = lambda r, f, y: (cx+r*sin(a0+2*pi*f), y, cz+r*cos(a0+2*pi*f)); N = turns*n; g = Rng(21)
    row = 6.6; steel, glass = 'dfe2e3', ['6f8da0', '7c9aac', '6684a0', '86a3b2']
    for j in range(N):
        f0, f1 = j/n, (j+1)/n; r0, r1 = rad(f0), rad(f1); t0, t1 = T(f0), T(f1)
        b = 0 if f0 >= turns-1-1e-6 else min(T(f0+1), T(f1+1))-9
        nm = [P(1, f, 0) for f in (f0, f1)]; nm = [(p[0]-cx, 0, p[2]-cz) for p in nm]
        y = floor(b/row)*row
        while y < max(t0, t1):
            for y0, y1, col, part in ((y, y+row*.26, 'c6ccce', FIXED), (y+row*.26, y+row, g.pick(glass), BAND)):
                q = [(0, y0), (1, y0), (1, y1), (0, y1)]
                q = clip(clip(q, lambda p: t0+(t1-t0)*p[0]-p[1]), lambda p: p[1]-b)
                if len(q) > 2:
                    p3 = [mix(P(r0, f0, p[1]), P(r1, f1, p[1]), p[0]) for p in q]; no = [mix(nm[0], nm[1], p[0]) for p in q]
                    m.poly(p3, col, part, no)
            y += row
        w = .034/ (2*pi)*1.0                    # steel fin on every joint, taller than the glass
        for f, r in ((f0, r0), ((f0+f1)/2, (r0+r1)/2)):
            top = T(f)+1.4; lo = b
            A, B, C, D = P(r+.75, f-w, 0), P(r+.75, f+w, 0), P(r, f-w, 0), P(r, f+w, 0)
            up = lambda p, y: (p[0], y, p[2])
            m.quad(up(A,lo), up(B,lo), up(B,top), up(A,top), steel)
            m.quad(up(C,lo), up(A,lo), up(A,top), up(C,top), steel); m.quad(up(B,lo), up(D,lo), up(D,top), up(B,top), steel)
        k0, k1 = (rad(f0-1) if f0 >= 1 else r0-1.2), (rad(f1-1) if f1 > 1 else r1-1.2)
        m.facing((P(r0+.8, f0, t0), P(r1+.8, f1, t1), P(r1+.8, f1, t1+1.6), P(r0+.8, f0, t0+1.6)), nm[0], 'eef0f0')
        m.facing((P(r0+.8, f0, t0+1.6), P(r1+.8, f1, t1+1.6), P(r1-.6, f1, t1+1.6), P(r0-.6, f0, t0+1.6)), (0,1,0), 'f2f3f2')
        if f0 >= 1: m.facing((P(r0, f0, t0), P(r1, f1, t1), P(k1, f1, t1), P(k0, f0, t0)), (0,1,0), 'a7a698' if j % 3 else '7d9460')
        else: m.facing((P(r0-.5, f0, 290), P(r1-.5, f1, 290), P(r1-.5, f1, t1+1.4), P(r0-.5, f0, t0+1.4)), mul(nm[0], -1), 'b8c0c4')
    m.cap(circle(cx, cz, 21, 24), 294, 'b7ae9b')
    m.prism(circle(cx, cz, 7, 12), 294, 322, 'cfd3d3', top='b4b7b6')
    e = P(rad(0)+.8, 0, 0); i = P(rad(1), 0, 0); s = P(rad(0)-.6, 0, 0)
    m.facing(((e[0],T(1),e[2]), (s[0],T(1),s[2]), (s[0],H+1.6,s[2]), (e[0],H+1.6,e[2])), (-cos(a0), 0, sin(a0)), 'f2f3f2')
    side = R['spiral_side']; tower(m, side, 0, 17, 3, 'd9d6cd', ['6d8794'], .35, .85); roof(m, side, 17, 1, .6, 'e6e3da', 'aaa69b')
def azrieli_sarona(m):
    r = R['sarona']; tower(m, r, 0, 17, 3, 'c9c9c4', ['5f7783', '6d8590'], .3, .82, seg=16, rng=Rng(4)); roof(m, r, 17, 1.2, .7, 'dedcd4', 'c3b78f')
    A0 = [(-101,-259),(-75,-210),(-88,-204.5),(-127,-245)]; A1 = [(-103,-255),(-79,-211),(-90,-207),(-126,-247)]
    B0 = [(-127,-243.5),(-88.5,-203),(-108,-190),(-139,-232)]; B1 = [(-124,-240),(-89,-201),(-111,-193),(-136,-236)]
    g = Rng(12); gl = ['8398a5', '7b909e', '8a9fab', '748a98', '6b818f']
    for lo, hi, h in ((A0, A1, 238), (B0, B1, 232)):
        for ring, top, y0, y1, rows in ((scale(lo, .97), lo, 0, 92, 15), (lo, hi, 92, h-6, 23)):
            tower(m, ring, y0, y1, rows, 'b9c4ca', gl, .16, .92, seg=11, top=top, rng=g, first=2 if y0 == 0 else 0)
        tower(m, hi, h-6, h, 1, 'e9ecec', '9db0bb', .2, .55); roof(m, grow(hi, .25), h, 1.4, 1, 'f1f2f0', '9d9c94')
        c = scale(hi, .45); m.prism(c, h, h+1.1, '77776f', top='6b6b64')
def marganit(m):
    c, d, gl = 'aaa497', '928c80', ['4b5257', '3f464b']; a = .02
    def slab(cx, cz, w, dd, h, rows, blind=()):
        r = rect(cx, cz, w, dd, a)
        for i in range(4):
            p, q = r[i], r[(i+1) % 4]; L = dist(p, q)
            if L > dd+1 or w < dd: 
                wall(m, p, q, 5, h-5, rows, c, gl, .34, .86, 1); k = round(L/3)
                for j in range(k+1): pier(m, p, q, min(max(j/k, .5/L), 1-.5/L), .8, .7, 0, h-5, 'b9b3a6')
            else: m.quad((q[0],0,q[1]), (p[0],0,p[1]), (p[0],h-5,p[1]), (q[0],h-5,q[1]), c); 
            m.quad((q[0],0,q[1]), (p[0],0,p[1]), (p[0],5,p[1]), (q[0],5,q[1]), d)
        # the heavy sloped top storey
        t = grow(r, 1.3)
        for i in range(4):
            p, q, u, v = r[i], r[(i+1) % 4], t[i], t[(i+1) % 4]
            m.quad((q[0],h-6,q[1]), (p[0],h-6,p[1]), (u[0],h-3.6,u[1]), (v[0],h-3.6,v[1]), d)
            m.quad((v[0],h-3.6,v[1]), (u[0],h-3.6,u[1]), (u[0],h,u[1]), (v[0],h,v[1]), 'b4aea1')
        roof(m, t, h, .8, .8, 'bdb7aa', '9b968a')
    slab(-214, -534.6, 34, 9.5, 62, 16); slab(-202.5, -556, 13, 17, 60, 15); slab(-220, -561, 17, 9, 56, 14)
    block(m, -205, -544, 11, 12, 0, 52, a, c, '9b968a'); block(m, -231, -542, 13, 8, 0, 7, a, c, '9b968a')
    X, Z = -221, -548.5                         # the mast: a concrete blade with a slot, platforms and a split tip
    for s in (-1, 1): block(m, X+s*2.9, Z, 3.4, 7.2, 0, 116, a, 'b4aea2')
    block(m, X, Z, 2.4, 5.2, 0, 114, a, '6e6a62')
    for i, (y, r) in enumerate(((88, 6.6), (93, 6.6), (98, 6.2), (103, 6), (108, 5.6))):
        m.prism(rect(X, Z, 2*r+1, 2*r-1, a), y, y+1.1, 'c2bcaf', bottom=True); 
        for s in (-1, 1): m.tube((X+s*r, y+1.1, Z+4), (X+s*r, y+3.2, Z+4), .55, 'e6e4dd', n=6)
    F = frame(X, Z, a)
    for s, h in ((-1, 138), (1, 129)):          # two leaning sails
        A, B, C, D = F(s*4.6,116,3.6), F(s*4.6,116,-3.6), F(s*1.1,116,-3.6), F(s*1.1,116,3.6); t = F(s*1.3,h,0)
        for p, q in ((A,B),(B,C),(C,D),(D,A)): m.poly((q, p, t), 'c0baad'); 
    m.tube((X,114,Z), (X,150,Z), .8, 'a14436', n=6, r1=.45); m.tube((X,150,Z), (X,166,Z), .4, 'e2e0da', n=5, r1=.15)
    for y in (142, 148, 154): m.box(X-1.6, X+1.6, y, y+.4, Z-.3, Z+.3, 'b9b7b0')
def shalom_meir(m):
    for k, p in enumerate(R['shalom_cut']):      # a street passes through the podium, and the tower stands across it
        tower(m, p, 0, 17, 3, 'd3cdbd', ['59666c', '66747a'], .35, .8, seg=12, rng=Rng(2+k)); roof(m, p, 17, 1.2, .7, 'dfd9ca', 'b5afa1')
    for x, z, w, d, c in ((-1930.5,671.5,17,19,LAWN), (-1909.5,683,9,7,LAWN), (-1909.5,668,19,14,'3d3f3c'), (-1925.5,657,11,6,'5fb4c4')): m.prism(rect(x, z, w+1.6, d+1.6, -.131), 17, 17.5, 'e3ddcf'); m.prism(rect(x, z, w, d, -.131), 17.4, 17.7, c)
    a = -.131; F = frame(-1914, 641.5, a); r = rect(-1914, 641.5, 57, 21, a); y0, y1 = 17, 112
    for i in range(4):
        A, B = r[i], r[(i+1) % 4]; L = dist(A, B)
        if L > 30:
            e = 2.2/L; q0, q1 = lerp2(A, B, e), lerp2(A, B, 1-e)
            for u, v in ((A, q0), (q1, B)): m.quad((v[0],y0,v[1]), (u[0],y0,u[1]), (u[0],118,u[1]), (v[0],118,v[1]), 'e6e1d6')
            wall(m, q0, q1, y0, y1, 26, 'e3ded3', ['4f5d66', '5b6a73', '46525a'], .5, .9, 5, rng=Rng(i+3)); m.quad((q1[0],y1,q1[1]), (q0[0],y1,q0[1]), (q0[0],118,q0[1]), (q1[0],118,q1[1]), 'f0ece2')
            n = outward(A, B)                   # sills throw the shadow line that gives the tower its stripes
            for k in range(26):
                y = y0+(y1-y0)*(k+.42)/26; o = .45
                m.quad((q1[0]+n[0]*o,y,q1[1]+n[1]*o), (q0[0]+n[0]*o,y,q0[1]+n[1]*o), (q0[0],y+.4,q0[1]), (q1[0],y+.4,q1[1]), 'f1ede4')
            mid = lerp2(A, B, .5); t = unit((B[0]-A[0], 0, B[1]-A[1]))
            for u0, u1, v0, v1 in lettering(24, 2.2, 'מגדל שלום מאיר'):
                Q = lambda u, y: (mid[0]-t[0]*(u-12)*-1+n[0]*.12, 113.6+y, mid[1]-t[2]*(u-12)*-1+n[1]*.12)
                m.facing((Q(u0,v0), Q(u1,v0), Q(u1,v1), Q(u0,v1)), (n[0],0,n[1]), '4a5057')
        else: m.quad((B[0],y0,B[1]), (A[0],y0,A[1]), (A[0],118,A[1]), (B[0],118,B[1]), 'e6e1d6')
    tower(m, grow(r, -1.6), 118, 123, 1, 'c9c3b6', ['39434a'], .05, .95, seg=8); m.cap(r, 118, 'c4beb1')
    m.prism(grow(r, .5), 123, 125.4, 'ece8dd', bottom=True, top=False); roof(m, grow(r, .5), 125.4, 1.2, .8, 'ece8dd', 'b2ada0')
    for u, w in ((-17, 13), (2, 16), (19, 9)): q = F(u, 0, 0); block(m, q[0], q[2], w, 9, 125.4, 129.4, a, 'cfc9bc', 'a8a397')
    m.tube(F(8,129,0), F(8,140,0), .2, 'c9c9c6', n=4)
def moshe_aviv(m):
    pod = [(1279.5,-1533.5),(1277.5,-1505),(1277.5,-1474),(1284,-1463),(1296,-1458.5),(1308,-1463),(1314.5,-1474),(1316.3,-1502),(1317.4,-1531.5),(1318,-1546),(1282,-1546)]
    tower(m, pod, 0, 13, 2, 'cfcbc2', ['56697a', '627689'], .3, .85, seg=12, rng=Rng(8)); roof(m, pod, 13, 1, .6, 'dcd8cf', 'aba79d')
    blue, fr = ['41608f', '47689a', '3b5884', '4e6f9e'], '8e97a8'
    r = [(1282,-1476),(1282,-1508.5),(1289,-1508.5),(1289.5,-1511.5),(1303,-1511.5),(1303.5,-1508.5),(1310.7,-1508.5),(1310.7,-1476)]
    tower(m, r, 13, 188, 40, fr, blue, .2, .94, bay=4.6, pw=.7, pd=.35, seg=17, rng=Rng(6), ribs='b9b6b0')
    tower(m, r, 188, 209, 6, 'd8d3c8', blue, .38, .86, bay=3, pw=1.1, pd=.35, seg=9, rng=Rng(7), ribs='d8d3c8'); roof(m, grow(r, .3), 209, 2, .8, 'e2ddd3', 'a8a499')
    c = (1296.3, -1476.4); tower(m, circle(*c, 14.6, 20), 13, 226, 48, 'a8adb6', blue, .2, .94, smooth=True, rng=Rng(9))
    for y in (92, 170): revolve(m, *c, [(14.9, y), (14.9, y+2.4)], 'd8d3c8', 24)
    tower(m, circle(*c, 14.6, 20), 226, 230, 1, 'd8d3c8', '39485e', .2, .8, smooth=True)
    revolve(m, *c, [(14.7, 230), (17.4, 232.6), (17.8, 235), (16.4, 235), (15, 232.4)], 'f0ede6', 24); m.disc((c[0], 232.4, c[1]), 15, 'y', 'b5b2a9', n=24)
    m.disc((c[0], 232.5, c[1]), 8, 'y', '8f9696', n=16)
def exchange_offices(m):
    r = R['exch_o']; r = [r[i] for i in range(len(r)) if i not in (3, 5, 11, 13)]; g = Rng(31); gl = ['32465a', '374c60', '2e4153', '3d5367']
    tower(m, grow(r, -1.6), 0, 14, 2, '8c9298', ['3a4a57'], .1, .9); m.prism(grow(r, .4), 14, 15.4, 'c9ccce', bottom=True)
    tower(m, r, 15.4, 190, 40, '6d7a86', gl, .14, .95, seg=16, rng=g); t = grow(r, -2.4)
    tower(m, r, 190, 198, 2, '6d7a86', gl, .14, .95, top=t); roof(m, t, 198, 1, .8, 'a9b0b5', '80837f')
    m.prism(scale(t, .4), 198, 200.5, '989c9c', top='84878a')
def exchange_homes(m):
    r = R['exch_r']; r = [r[i] for i in range(len(r)) if i not in (3, 5, 9, 14)]; o = grow(r, 1.5); n = len(r); gl = ['4c6472', '587180', '42586a']; g = Rng(33)
    r = ccw(r); o = grow(r, 1.5)
    tower(m, r, 0, 12, 2, 'dfe0dd', ['4a5d69'], .1, .85)
    for k in range(48):
        y = 12+k*3.95; q = [o, grow(r, 1.0), grow(r, .2)][0 if k < 45 else k-45] if k >= 45 else o
        for i in range(n):
            a, b, c, d = r[i], r[(i+1) % n], q[i], q[(i+1) % n]
            m.quad((d[0],y,d[1]), (c[0],y,c[1]), (c[0],y+1.35,c[1]), (d[0],y+1.35,d[1]), 'f1f1ee')
            m.quad((d[0],y+1.35,d[1]), (c[0],y+1.35,c[1]), (a[0],y+1.0,a[1]), (b[0],y+1.0,b[1]), 'dcdcd7')
            m.quad((b[0],y+1.0,b[1]), (a[0],y+1.0,a[1]), (a[0],y+3.95,a[1]), (b[0],y+3.95,b[1]), g.pick(gl), BAND)
    y = 12+48*3.95; t = grow(r, -3)
    for i in range(n):
        a, b, c, d = r[i], r[(i+1) % n], t[i], t[(i+1) % n]; m.quad((b[0],y,b[1]), (a[0],y,a[1]), (c[0],y+3.4,c[1]), (d[0],y+3.4,d[1]), 'f1f1ee')
    roof(m, t, y+3.4, 1, .8, 'f1f1ee', 'b3b1a9'); m.prism(scale(t, .4), y+3.4, y+5.6, 'd9d9d4', top='c2c1ba')
def diamond_tower(m):
    a = .035; r = rect(-0+1145, -1541, 50, 20, a); W = 'dcdad2'
    m.prism(rect(1145, -1541, 56, 27, a), 0, 5, 'c4c0b6', top='aba79c')
    for i in range(4):
        A, B = r[i], r[(i+1) % 4]; L = dist(A, B)
        if L > 30:
            q0, q1 = lerp2(A, B, 2/L), lerp2(A, B, 1-2/L)
            for u, v in ((A, q0), (q1, B)): m.quad((v[0],5,v[1]), (u[0],5,u[1]), (u[0],115,u[1]), (v[0],115,v[1]), W)
            wall(m, q0, q1, 5, 110, 27, 'c5cacb', ['7089a0', '7a93a8', '677f95', '859db0'], .24, .92, 12, rng=Rng(40+i)); m.quad((q1[0],110,q1[1]), (q0[0],110,q0[1]), (q0[0],115,q0[1]), (q1[0],115,q1[1]), W)
            for j in range(13): pier(m, q0, q1, min(max(j/12, .006), .994), .35, .3, 5, 110, 'e4e3dd')
        else:
            q0, q1 = lerp2(A, B, .4), lerp2(A, B, .6)
            for u, v in ((A, q0), (q1, B)): m.quad((v[0],5,v[1]), (u[0],5,u[1]), (u[0],115,u[1]), (v[0],115,v[1]), 'cfcdc5')
            wall(m, q0, q1, 5, 115, 27, '8c969b', ['4b5f6d'], .2, .9)
    roof(m, r, 115, 1.4, .8, 'e6e4dc', 'a9a69c')
    for u, w in ((-13, 14), (8, 20)): p = frame(1145, -1541, a)(u, 0, 0); block(m, p[0], p[2], w, 9, 115, 118.6, a, 'cfccc2', 'aaa79d')
    for u in (-8, 14): p = frame(1145, -1541, a)(u, 0, 0); m.tube((p[0],118,p[2]), (p[0],128,p[2]), .2, 'c9c9c6', n=4)

def bloomfield(m):
    cx, cz, ang = -2681.5, 2021.7, 15.9*pi/180; F = frame(cx, cz, ang)
    def sup(a, b, e, n=48):                    # superellipse: v is the pitch length, u the width
        out = []
        for i in range(n):
            t = 2*pi*(i+.5)/n; c, s = cos(t), sin(t); k = (abs(c)**e+abs(s)**e)**(-1/e); out.append((a*c*k, b*s*k))
        return out
    n = 48; inner, outer = sup(39.5, 57.5, 9), sup(95, 73, 2.9); rnd = Rng(77)
    m.quad(*[F(u,.25,v) for u, v in ((-40,-58),(-40,58),(40,58),(40,-58))], '7e8a86')
    L = 105/14                                  # mown stripes and markings
    for i in range(14): m.quad(*[F(u,.3,-52.5+L*(i+k)) for u, k in ((-34,0),(-34,1),(34,1),(34,0))], '4f8a35' if i % 2 else '5b973d')
    def line(u0, u1, v0, v1): m.quad(*[F(u,.36,v) for u, v in ((u0,v0),(u0,v1),(u1,v1),(u1,v0))], 'eef0ea')
    w = .22
    for s in (-1, 1): line(s*34-w, s*34+w, -52.5, 52.5); line(-34, 34, s*52.5-w, s*52.5+w); line(-20.2, 20.2, s*36-w, s*36+w); line(-20.2-w, -20.2+w, min(s*36,s*52.5), max(s*36,s*52.5)); line(20.2-w, 20.2+w, min(s*36,s*52.5), max(s*36,s*52.5))
    line(-34, 34, -w, w)
    for i in range(20):
        a, b = 2*pi*i/20, 2*pi*(i+1)/20; m.facing([F(r*cos(t),.36,r*sin(t)) for r, t in ((9,a),(9,b),(9.4,b),(9.4,a))], (0,1,0), 'eef0ea')
    for s in (-1, 1):
        for u in (-3.7, 3.7): m.tube(F(u,.3,s*52.6), F(u,2.8,s*52.6), .12, 'ffffff', n=4)
        m.tube(F(-3.7,2.8,s*52.6), F(3.7,2.8,s*52.6), .12, 'ffffff', n=4)
    seats = ['465a98', '4d629f', '566ba6', '6377ad', '7587b6', '8d9cc2', '4a5e9b', '5a6fa8']
    K = 9; H = lambda t: 1.6+14.4*t**1.12
    ring = lambda t: [mix(p, q, t) for p, q in zip(inner, outer)]; back = .84
    for i in range(n): m.facing((F(*_y(inner[i],.3)), F(*_y(inner[(i+1)%n],.3)), F(*_y(inner[(i+1)%n],H(0))), F(*_y(inner[i],H(0)))), sub(F(0,0,0), F(*_y(inner[i],0))), 'd9dcde')
    for k in range(K):
        t0, t1 = back*k/K, back*(k+1)/K; A, B = ring(t0), ring(t1)
        for i in range(n):
            j = (i+1) % n; col = '9aa0a4' if i % 6 == 0 or k == 4 else None
            for h in ((0, 1),) if col else ((0, .5), (.5, 1)):
                a0, a1, b0, b1 = mix(A[i], A[j], h[0]), mix(A[i], A[j], h[1]), mix(B[i], B[j], h[0]), mix(B[i], B[j], h[1])
                m.facing((F(*_y(a0,H(t0))), F(*_y(a1,H(t0))), F(*_y(b1,H(t1))), F(*_y(b0,H(t1)))), (0,1,0), col or rnd.pick(seats))
    A, B = ring(back), outer; y = H(back)      # upper walkway, shroud, and the open steel frame below it
    out2 = [(u*1.045, v*1.045) for u, v in outer]
    for i in range(n):
        j = (i+1) % n; o = sub(F(*_y(outer[i],0)), F(0,0,0)); q = lambda P, i, y: F(*_y(P[i], y))
        m.facing((q(A,i,y), q(A,j,y), q(B,j,y), q(B,i,y)), (0,1,0), 'c3c6c6')
        m.facing((q(outer,i,13.5), q(outer,j,13.5), q(out2,j,21), q(out2,i,21)), o, 'f3f4f2'); m.facing((q(outer,i,y), q(outer,j,y), q(out2,j,21), q(out2,i,21)), mul(o,-1), 'dfe2e2')
        m.facing((q(ring(.45),i,4.5), q(ring(.45),j,4.5), q(outer,j,13.5), q(outer,i,13.5)), add(o,(0,-60,0)), '8f9496')
        c = ring(.83); m.facing((q(c,i,0), q(c,j,0), q(c,j,5.2), q(c,i,5.2)), o, '44506b' if i % 5 else 'e4e6e4'); m.facing((q(c,i,5.2), q(c,j,5.2), q(c,j,10.6), q(c,i,10.6)), o, '6f828c', BAND)
        m.facing((q(c,i,5.2), q(c,j,5.2), q(outer,j,5.2), q(outer,i,5.2)), (0,1,0), 'c6c8c5'); m.facing((q(outer,i,4.6), q(outer,j,4.6), q(outer,j,6.2), q(outer,i,6.2)), o, 'eceeec')
        m.tube(q(outer,i,0), q(outer,i,13.6), .42, 'f1f2f0', n=4, caps=(False,False), smooth=False)
        if i % 2: m.tube(q(outer,i,6.2), q(outer,j,13.4), .16, 'e4e6e4', n=3, caps=(False,False), smooth=False)
    for s in (-1, 1):                           # the two arched trusses
        N = 14; arch = lambda t: 21+17.5*(1-(2*t-1)**2)**.8; W = 'f6f7f5'; flat = lambda t: 20.5+9*(1-(2*t-1)**2)**.55
        T = [F(s*52, arch(i/N), -65+130*i/N) for i in range(N+1)]; I = [F(s*(52-3), flat(i/N), -65+130*i/N) for i in range(N+1)]; O = [F(s*(52+3), flat(i/N), -65+130*i/N) for i in range(N+1)]
        for i in range(N):
            for C, r in ((T,.55), (I,.42), (O,.42)): m.tube(C[i], C[i+1], r, W, n=4, caps=(False,False), smooth=False)
            for C in (I, O):
                if 0 < i: m.tube(C[i], T[i], .22, W, n=3, caps=(False,False), smooth=False)
                m.tube(C[i], T[i+1], .22, W, n=3, caps=(False,False), smooth=False)
            if i: m.tube(I[i], O[i], .2, W, n=3, caps=(False,False), smooth=False)
        for v in (-65, 65): m.tube(F(s*52,12,v*.985), F(s*52,21,v), .9, W, n=6)
        for i in range(9 if s > 0 else 0):      # east: bare purlins
            v = -34+8.5*i; m.tube(F(55,27.5,v), F(88,21.5,v), .3, W, n=4, caps=(False,False), smooth=False)
        if s < 0:                               # west: a partial roof
            for i in range(8):
                v0, v1 = -36+9*i, -27+9*i
                for up in (1, -1): m.facing((F(-55,27.5,v0), F(-55,27.5,v1), F(-88,22.5,v1), F(-88,22.5,v0)), (0,up,0), 'dfe4e6' if i % 2 else 'cfd6d9')
            for i in range(9): m.tube(F(-55,27.7,-36+9*i), F(-88,22.7,-36+9*i), .25, W, n=3, caps=(False,False), smooth=False)
def _y(p, y): return (p[0], y, p[1])

def clock_tower(m):
    a = 20*pi/180; F = frame(-3181.5, 1659.5, a); S, D, T = 'dcbd87', 'c9a670', 'e8cfa0'
    sq = lambda w: rect(-3181.5, 1659.5, w, w, a)
    m.prism(rect(-3181.5, 1659.5, 6.6, 6.6, a), 0, .5, 'cbb68f', top='d8c8a6'); m.prism(sq(4.7), .5, 1.3, D, top=T)
    y = 1.3
    for w, h in ((4.2, 4.5), (4.0, 4.4), (3.8, 4.2)):   # three storeys, each a little narrower, with a cornice
        r = sq(w); m.prism(r, y, y+h, S, top=False)
        for i in range(4):
            A, B = r[i], r[(i+1) % 4]
            for t in (.09, .91): pier(m, A, B, t, .5, .14, y, y+h-.1, T)
            n = outward(A, B); o = .06; mid = lerp2(A, B, .5); t = ((B[0]-A[0])/w, (B[1]-A[1])/w)
            Q = lambda u, v, k=o: (mid[0]+t[0]*u+n[0]*k, v, mid[1]+t[1]*u+n[1]*k); g = y == 1.3
            for hw, y0, y1, c, p, k in ((.78, y+.7, y+2.6, T, FIXED, .07), (.55, y+(.05 if g else .85), y+2.5, 'cdbf97' if g else '3c4650', FIXED if g else BAND, .1)):
                m.facing([Q(-hw,y0,k), Q(hw,y0,k), Q(hw,y1,k)]+[Q(hw*cos(pi*q/6),y1+hw*sin(pi*q/6),k) for q in range(1,6)]+[Q(-hw,y1,k)], (n[0],0,n[1]), c, p)
        y += h; m.prism(sq(w+.5), y, y+.22, T, bottom=True); m.prism(sq(w+.8), y+.22, y+.45, T, bottom=True, top=D); y += .45
    c, cl = '4a5a50', ['55675b', '475850']      # copper roof: a gable with a clock on every side, then the spire
    r, w = sq(4.3), 4.3; apex = (-3181.5, y+4.3, 1659.5)
    for i in range(4):
        A, B = r[i], r[(i+1) % 4]; n = outward(A, B); mid = lerp2(A, B, .5); pk = (mid[0], y+2.75, mid[1]); a3, b3 = (A[0],y,A[1]), (B[0],y,B[1])
        m.facing((a3, b3, pk), (n[0],0,n[1]), cl[0]); m.facing((a3, pk, apex), (0,1,0), cl[1]); m.facing((b3, pk, apex), (0,1,0), c)
        t = ((B[0]-A[0])/w, (B[1]-A[1])/w)
        for rr, col, k, part in ((.86, '2f3833', .06, FIXED), (.76, 'f7f3e4', .1, BAND)):
            m.facing([(mid[0]+t[0]*rr*cos(q*pi/8)+n[0]*k, y+1.02+rr*sin(q*pi/8), mid[1]+t[1]*rr*cos(q*pi/8)+n[1]*k) for q in range(16)], (n[0],0,n[1]), col, part)
        for th, l, ww in ((1.0, .6, .05), (2.75, .42, .07)):
            d = (cos(th), sin(th)); e = (-d[1]*ww, d[0]*ww); P = lambda u, v: (mid[0]+t[0]*u+n[0]*.13, y+1.02+v, mid[1]+t[1]*u+n[1]*.13)
            m.facing((P(-e[0],-e[1]), P(e[0],e[1]), P(d[0]*l+e[0],d[1]*l+e[1]), P(d[0]*l-e[0],d[1]*l-e[1])), (n[0],0,n[1]), '20262a')
    X, Z = -3181.5, 1659.5
    revolve(m, X, Z, [(1.25, y+2.6), (.95, y+4.6), (.95, y+4.9), (.3, y+7.2), (.24, y+7.6), (.55, y+8.05), (.58, y+8.4), (.1, y+9.2), (.05, y+10.4)], ['475850','55675b','475850','55675b','3c4a43','4a5a50','55675b','b99a4f'], 8, a0=a, smooth=False)
def habima(m):
    ang = .24; F = frame(-1031.8, -317, ang); W, W2 = 'efece3', 'e2ded3'
    r = rect(-1031.8, -317, 45, 60, ang); q = ccw(r)
    # the box rises toward the square; its roof slopes
    hs = {}; loc = lambda p: ((p[0]+1031.8)*cos(ang)+(p[1]+317)*sin(ang), -(p[0]+1031.8)*sin(ang)+(p[1]+317)*cos(ang))
    top = lambda p: 23+4.4*(loc(p)[0]/22.5)
    for i in range(4):
        a, b = q[i], q[(i+1) % 4]; m.quad((b[0],0,b[1]), (a[0],0,a[1]), (a[0],top(a),a[1]), (b[0],top(b),b[1]), W); n = outward(a, b); L = dist(a, b)
        for k in (.3, .5, .7):                  # panel lines
            y0, y1 = top(a)*k, top(b)*k; o = .05; m.quad((b[0]+n[0]*o,y1,b[1]+n[1]*o), (a[0]+n[0]*o,y0,a[1]+n[1]*o), (a[0]+n[0]*o,y0+.18,a[1]+n[1]*o), (b[0]+n[0]*o,y1+.18,b[1]+n[1]*o), 'cbc7bb')
        for j in range(5):                      # narrow slot windows near the top
            t = .1+.045*j; y = top(a)+(top(b)-top(a))*t-5.4; s = .35/L; P = lambda tt, yy: (a[0]+(b[0]-a[0])*tt+n[0]*.08, yy, a[1]+(b[1]-a[1])*tt+n[1]*.08)
            m.quad(P(t+s,y), P(t-s,y), P(t-s,y+2.6), P(t+s,y+2.6), '4d5a60', BAND)
    inn = grow(q, -1)
    for i in range(4):
        a, b, c, d = q[i], q[(i+1) % 4], inn[i], inn[(i+1) % 4]
        m.facing(((a[0],top(a),a[1]), (b[0],top(b),b[1]), (d[0],top(d),d[1]), (c[0],top(c),c[1])), (0,1,0), 'f4f2ea'); m.quad((c[0],top(c)-1.4,c[1]), (d[0],top(d)-1.4,d[1]), (d[0],top(d),d[1]), (c[0],top(c),c[1]), W2)
    m.facing([(p[0],top(p)-1.4,p[1]) for p in inn], (0,1,0), 'd2cfc5')
    for u, v, w, d, h in ((4,-6,24,30,2.6), (-4,14,20,8,1.4), (12,-22,10,8,3)): p = F(u,0,v); y = 23+4.4*u/22.5-2; block(m, p[0], p[2], w, d, y, y+h, ang, 'e4e1d8', 'c6c3b9')
    for u in range(5): p = F(6+u*3-6,0,-8); y = 25.2; block(m, p[0], p[2], 1.8, 20, y-1, y+.5, ang, 'b9b7af', '9ea09b')
    c = F(0,0,29); n = 18                        # the glass drum of the lobby and the white drum behind it
    def half(r0, y0, y1, cols, part=FIXED, lean=0, w=2):
        for i in range(n):
            t0, t1 = ang+pi*i/n, ang+pi*(i+1)/n; P = lambda t, y, r: (c[0]+r*cos(t), y, c[2]+r*sin(t))
            m.quad(P(t1,y0,r0), P(t0,y0,r0), P(t0,y1,r0+lean), P(t1,y1,r0+lean), cols, part, [(cos(t),0,sin(t)) for t in (t1,t0,t0,t1)])
    half(21, 0, .8, 'cfccc2')
    for k in range(4): half(21, .8+2.7*k, 3.3+2.7*k, ['5f8184','688b8d','5a7a7e','6f9293'][k], BAND); half(21.12, 3.3+2.7*k, 3.5+2.7*k, 'e8ebe8')
    half(21.5, 11.6, 13, W)
    for i in range(n+1):
        t = ang+pi*i/n; p = [(c[0]+r*cos(t+s), 0, c[2]+r*sin(t+s)) for r, s in ((21.35,-.006),(21.35,.006))]; m.quad((p[1][0],.8,p[1][2]), (p[0][0],.8,p[0][2]), (p[0][0],11.6,p[0][2]), (p[1][0],11.6,p[1][2]), 'eef0ee')
    fan = lambda r, y, col: m.facing([(c[0]+r*cos(ang+pi*i/n), y, c[2]+r*sin(ang+pi*i/n)) for i in range(n+1)], (0,1,0), col)
    fan(21.5, 13, 'dedbd1'); half(15, 13, 18.5, W); fan(15, 18.5, 'dedbd1')
    s0, s1 = F(22.6,0,26), F(27.6,0,-24)         # the curling white side wing along the square
    pts = [(22.5,30,9), (26.5,26,8), (28,16,5.2), (28.4,4,4.2), (28.4,-12,4.6), (27,-25,6), (22.5,-29,7)]
    for (u0,v0,h0), (u1,v1,h1) in zip(pts, pts[1:]):
        A, B = F(u0,0,v0), F(u1,0,v1); o = sub(F(60,0,(v0+v1)/2), F(0,0,(v0+v1)/2)); up = lambda p, y: (p[0], y, p[2]); C, D = F(22.5,0,max(min(v0,30),-30)), F(22.5,0,max(min(v1,30),-30))
        m.facing((A, B, up(B,h1), up(A,h0)), o, 'f5f3ec'); m.facing((up(A,h0), up(B,h1), up(D,h1), up(C,h0)), (0,1,0), 'e6e3d9')
    m.prism(circle(-1012.6, -338.3, 2.4, 10), 0, 25, W, smooth=True, top='d2cfc5')
    A, B = F(22.62,0,-4), F(22.62,0,14); n = unit(sub(F(1,0,0), F(0,0,0)))
    for u0, u1, v0, v1 in lettering(9.5, 2.0, 'הבימה'): m.facing([F(22.6,15.5+v,.5+u) for u, v in ((u0,v0),(u1,v0),(u1,v1),(u0,v1))], n, '7d8083')
def museum(m):
    r = ccw(R['amir']); W = ['e4e1d8', 'd6d2c8', 'dcd9cf', 'c9c5bb']; g = Rng(5); H = lambda p: 15.5+4.5*max(0, min(1, (p[1]+862)/92))
    n = len(r); C = (sum(p[0] for p in r)/n, sum(p[1] for p in r)/n)
    for i in range(n):
        a, b = r[i], r[(i+1) % n]; L = dist(a, b); o = outward(a, b); k = max(2, round(L/7.5)); face = i % 2 == 0
        def P(j, l):
            t = j/k; p = lerp2(a, b, t); s = sin(pi*t); hb = H(p); z = ((j+l) % 2)*1.0
            y = [0, 3.4+1.6*z*s, 8.2+1.2*(1-z)*s, hb][l]; q = [-.4-1.2*s*z, -.6-2.6*s*z, 1.0*s, 0][l]
            return (p[0]+o[0]*q, y, p[1]+o[1]*q)
        for j in range(k):
            for l in range(3):
                A, B, D, E = P(j,l), P(j+1,l), P(j+1,l+1), P(j,l+1); slot = L > 25 and l == 1 and j % 3 == 1
                if l < 2:
                    if (j+l) % 2: m.facing((A,B,D), (o[0],0,o[1]), g.pick(W)); m.facing((A,D,E), (o[0],0,o[1]), '46555c' if slot else g.pick(W), BAND if slot else FIXED)
                    else: m.facing((A,B,E), (o[0],0,o[1]), g.pick(W)); m.facing((B,D,E), (o[0],0,o[1]), '46555c' if slot else g.pick(W), BAND if slot else FIXED)
                else: m.facing((A,B,D,E), (o[0],0,o[1]), g.pick(W))
        if i == [dist(r[j], r[(j+1) % n]) for j in range(n)].index(max(dist(r[j], r[(j+1) % n]) for j in range(n))):
            A, B = lerp2(a, b, .4), lerp2(a, b, .58); m.facing([(p[0]+o[0]*1.1, y, p[1]+o[1]*1.1) for p, y in ((A,0),(B,0),(B,6.2),(A,6.2))], (o[0],0,o[1]), '8fb0b4', BAND)
    c3 = (C[0], 18.2, C[1])                     # roof planes fold up to a ridge; long skylight and the Lightfall diamond
    for i in range(n): a, b = r[i], r[(i+1) % n]; m.facing(((a[0],H(a),a[1]), (b[0],H(b),b[1]), c3), (0,1,0), ['e6e2d6','ddd9cd','d6d2c6'][i % 3])
    sky = lambda pts, y: (m.prism(pts, y-2.6, y, 'cfccc2', top='6c97a0', toppart=BAND), None)
    sky(rect(-398, -823, 38, 5, -.27), 19.6); sky(ccw([(-396,-818),(-385,-806),(-391,-787),(-399,-800)]), 20.0)
    for x, z in ((-391,-846), (-394,-840), (-389,-838)): block(m, x, z, 7, 3, 14, 18.2, -.36, 'f0eee6', '9fb4b8')
    A = -.36                                     # the 1971 building: four concrete galleries around a hall
    for x, z, w, d, h in ((-361,-855,29,25,12), (-338,-858,21,31,14), (-308,-880.5,38,21,14), (-298,-857,31,20,13), (-311,-822.5,38,25,15), (-331,-842,19,14,10), (-320,-850,24,22,9)):
        s = rect(x, z, w, d, A); tower(m, s, 0, h, 1, 'c2bdb0', '56626a', .12, .3); roof(m, s, h, 1, .7, 'cdc8bb', 'c4c0b2'); F = frame(x, z, A); k = round(w/7)
        if h > 11:
            for j in range(k):                  # north lights
                u0, u1 = -w/2+1.5+(w-3)*j/k, -w/2+1.5+(w-3)*(j+.8)/k; e = d/2-2
                m.facing((F(u0,h,-e), F(u0,h,e), F(u0,h+2.4,e), F(u0,h+2.4,-e)), sub(F(-1,0,0),F(0,0,0)), '7d949b', BAND); m.facing((F(u0,h+2.4,-e), F(u0,h+2.4,e), F(u1,h,e), F(u1,h,-e)), (0,1,0), 'd8d4c8')
                for s_ in (-e, e): m.facing((F(u0,h,s_), F(u0,h+2.4,s_), F(u1,h,s_)), sub(F(0,0,s_),F(0,0,0)), 'c2bdb0')
def dizengoff_center(m):
    W = 'dfdbd0'; gl = ['5b6b73', '66777f']
    west = [(-1423,-619.2),(-1445.8,-659.3),(-1450.5,-660.2),(-1469.1,-654),(-1498.5,-637.1),(-1514.1,-622.2),(-1530.8,-599.1),(-1537.4,-587.9),(-1473,-573.7),(-1364.2,-497.3),(-1347.3,-526),(-1347.9,-528.9),(-1369,-549.7),(-1378.4,-559.9),(-1392.3,-574.8),(-1416.7,-608.9)]
    east = [(-1419.4,-660.6),(-1409.1,-639.2),(-1404.5,-633.8),(-1397.2,-624.8),(-1380.6,-601.1),(-1357.9,-575.6),(-1348.9,-565.6),(-1340.2,-557.1),(-1332,-555.9),(-1329.7,-558),(-1297.5,-620),(-1313.7,-630.7),(-1331.3,-638.2),(-1377.1,-649.3),(-1398.6,-652.3),(-1413.9,-663.9)]
    for w in (west, east): tower(m, w, 0, 14, 3, W, gl, .5, .84, seg=16, rng=Rng(3)); roof(m, grow(w, .3), 14, 1.5, .8, 'eae6dc', 'b3aea2')
    for q in ([(-1404.5,-633.8),(-1423,-619.2),(-1416.7,-608.9),(-1397.2,-624.8)], [(-1369,-549.7),(-1348.9,-565.6),(-1357.9,-575.6),(-1378.4,-559.9)]):
        tower(m, q, 6, 13, 1, W, gl, .3, .75); m.cap(q, 13, 'cbc7bb'); m.cap(q, 6, '8d897f', down=True)
    c, n = (-1364.4, -608), 26                  # the residential tower: a zigzag plan, slabs that swap sides floor by floor
    def star(k, r=17.2, d=1.5): return [(c[0]+(r+(d if (i+k) % 2 else -d))*cos(2*pi*i/n), c[1]+(r+(d if (i+k) % 2 else -d))*sin(2*pi*i/n)) for i in range(n)]
    F_ = 26; h = 3.2; y0 = 14+3
    m.prism(circle(*c, 14.5, 16), 14, y0, 'a9a59a', top=False, smooth=True)
    for f in range(F_):
        s = ccw(star(f//2)); y = y0+f*h
        for i in range(n):
            a, b = s[i], s[(i+1) % n]
            m.quad((b[0],y,b[1]), (a[0],y,a[1]), (a[0],y+1.3,a[1]), (b[0],y+1.3,b[1]), 'ece9e0'); m.quad((b[0],y+1.3,b[1]), (a[0],y+1.3,a[1]), (a[0],y+h,a[1]), (b[0],y+h,b[1]), '56676f' if i % 2 else '4a5a63', BAND)
        if f % 2 and f < F_-1:               # close the step where the zigzag swaps: a terrace or a soffit at every point
            q = ccw(star(f//2+1)); rad = lambda p: dist(p, c)
            for i in range(n):
                j = (i+1) % n; X = lerp2(lerp2(s[i], s[j], .5), lerp2(q[i], q[j], .5), .5)
                for w in (i, j): m.facing([(p[0], y+h, p[1]) for p in (s[w], q[w], X)], (0, 1 if rad(s[w]) > rad(q[w]) else -1, 0), 'd6d2c7')
    y = y0+F_*h; m.cap(ccw(star(1)), y, 'c4c0b5')
    for i in range(16): t = 2*pi*i/16; p, q = (c[0]+17*cos(t), c[1]+17*sin(t)), (c[0]+13.6*cos(t), c[1]+13.6*sin(t)); m.poly([(p[0],y,p[1]),(q[0],y,q[1]),(q[0],y+6,q[1]),(p[0],y+3.4,p[1])], 'f1eee6'); m.poly([(p[0],y,p[1]),(q[0],y,q[1]),(q[0],y+6,q[1]),(p[0],y+3.4,p[1])][::-1], 'e2dfd6')
    tower(m, circle(*c, 13.6, 20), y, y+6, 2, 'f1eee6', ['56676f'], .35, .8, smooth=True); m.cap(circle(*c, 13.6, 20), y+6, 'd0ccc2')
    m.prism(circle(*c, 9, 12), y+6, y+10, 'f1eee6', smooth=True, top='d9d6cc'); block(m, c[0]-1, c[1], 7, 9, y+10, y+15.5, .5, 'f4f1ea', 'dcd9cf'); block(m, c[0]+3, c[1]+2, 5, 5, y+10, y+13, .5, 'ece9e0', 'dcd9cf')
    for u in (-2, 1): m.tube((c[0]+u,y+15,c[1]), (c[0]+u,y+22,c[1]), .16, 'c9c9c6', n=4)
    d = (-1456, -614); tower(m, circle(*d, 16.4, 24), 14, 74, 17, 'd3d4d0', ['33475a', '3d5368', '2c3d4d'], .16, .88, smooth=True, rng=Rng(8), bay=4.3, pw=.8, pd=.3)
    revolve(m, *d, [(16.6,74),(17.2,74.6),(17.2,76.4),(14.4,76.4),(14.4,74.4)], 'e9e8e2', 24); m.disc((d[0],74.4,d[1]), 14.4, 'y', 'aeaca2', n=24)
    revolve(m, *d, [(9.5,74.4),(9.5,77.6),(8,77.6),(8,75)], 'e2e0d8', 20); m.disc((d[0],75,d[1]), 8, 'y', '8d8c84', n=16)
    for i in range(12): t = 2*pi*i/12; m.tube((d[0]+9.5*cos(t),76.6,d[1]+9.5*sin(t)), (d[0]+14.4*cos(t),76.2,d[1]+14.4*sin(t)), .25, 'e9e8e2', n=3, caps=(False,False))
    k = 15                                       # the white stepped fan over the southern hall
    for i in range(k):
        t = i/k; p, q = mix((-1412,-586), (-1362,-552), t), mix((-1432,-572), (-1368,-530), t); p2, q2 = mix((-1412,-586), (-1362,-552), t+.8/k), mix((-1432,-572), (-1368,-530), t+.8/k)
        bow = 6*sin(pi*t); z = 15.2+1.6*sin(pi*t); A = [(p[0]-bow*.5,p[1]+bow),(p2[0]-bow*.5,p2[1]+bow),(q2[0],q2[1]),(q[0],q[1])]; m.prism(A, 14, z, 'efece4', top='f3f1ea' if i % 2 else 'dfdcd3')
    for x, z, w, d, h, a in ((-1482,-640,30,9,4.5,-.5), (-1372,-516,16,12,4,.6), (-1445,-648,10,8,3.4,.3), (-1388,-640,7,6,4,.3)): block(m, x, z, w, d, 14, 14+h, a, 'dcd8cd', 'b9b5a9')
    block(m, -1351, -537, 14, 12, 14, 19, .6, 'd5d1c6', 'b0aca0')
    b = frame(-1322, -590, 2.05)                 # barrel roof beside the tower
    for i in range(8):
        t0, t1 = pi*i/8, pi*(i+1)/8; m.facing((b(-17,14+5*sin(t0),7*cos(t0)), b(17,14+5*sin(t0),7*cos(t0)), b(17,14+5*sin(t1),7*cos(t1)), b(-17,14+5*sin(t1),7*cos(t1))), sub(b(0,sin((t0+t1)/2),cos((t0+t1)/2)), b(0,0,0)), 'a9bcc6' if i % 2 else 'b7c8d0')
    for s in (-17, 17): m.facing([b(s,14+5*sin(pi*i/8),7*cos(pi*i/8)) for i in range(9)], sub(b(s,0,0), b(0,0,0)), 'dedacf')
    g = Rng(15); cars = ['f2f2f0', '30353b', '9aa0a6', 'b8322c', '35588c', 'dfe0de', '5c6168']   # rooftop parking
    for x, z, a, k in ((-1506,-612,.35,12), (-1501,-602,.35,12), (-1497,-592,.35,11), (-1440,-590,.35,6), (-1408,-566,.7,8), (-1398,-556,.7,8), (-1384,-541,.7,7), (-1395,-641,.25,8), (-1340,-632,.4,9), (-1318,-616,.4,5)):
        for i in range(k):
            if g() < .25: continue
            px, pz = x+cos(a)*3.1*i, z+sin(a)*3.1*i; col = g.pick(cars); m.prism(rect(px, pz, 1.8, 4.3, a), 14.2, 15.0, col); m.prism(rect(px, pz, 1.5, 2.2, a), 15.0, 15.6, '2c343a', top=col)
def reading(m):
    A = -.635; W, gl = 'eeebe0', ['55646c', '626f76']; F = frame(-1113, -3805, A)
    def b(u, v, w, d, h, rows=2, col=W, deck='c9c5b8', lo=.35, hi=.78, bay=5):
        p = F(u, 0, v); r = rect(p[0], p[2], w, d, A); tower(m, r, 0, h, rows, col, gl, lo, hi, bay=bay, pw=1.6 if col == W else 1.2, pd=.35); roof(m, r, h, 1, .7, 'f5f2e8' if col == W else col, deck); return p
    b(0, -12, 118, 56, 15, 2); b(-43, 12, 32, 60, 11, 2); b(28, 34, 46, 38, 12, 2, 'dcd6c6'); b(-44, 28, 14, 42, 13, 2)
    b(-46, 2, 24, 26, 20, 3); b(-49, 0, 13, 15, 26, 3)                                  # the stepped white head house
    for v in (-30, -14, -4): 
        p = F(12, 0, v); r = rect(p[0], p[2], 74, 6, A); m.prism(r, 15, 18, 'd9d5c9', top='8a9698')     # monitor roofs
        q = rect(p[0], p[2], 72, 6.1, A); wall(m, *([(q[i], q[(i+1)%4]) for i in range(4) if dist(q[i], q[(i+1)%4]) > 20][0]), 15.4, 17.8, 1, 'd9d5c9', gl, .1, .9)
    # the brown boiler house and the tall block beside it
    def brown(cx, cz, w, d, h, rows, col='a8927a', deck='bfb7a6'):
        r = rect(cx, cz, w, d, A); tower(m, r, 0, h, rows, col, ['5d5a55'], .6, .82, bay=6, pw=.6, pd=.35, ribs='947f69'); roof(m, r, h, 1.2, .7, 'b7a289', deck)
    brown(-1005, -3888, 84, 36, 26, 3); brown(-1021, -3908, 50, 14, 44, 5); brown(-1073, -3892, 15, 26, 40, 5, 'c9bfae')
    for u in (-18, -6, 6, 18): p = frame(-1021, -3908, A)(u, 0, 0); m.tube((p[0],44,p[2]), (p[0],49,p[2]), .9, 'c9c5ba', n=8)
    for u in (24, 40): p = F(u, 0, -26); block(m, p[0], p[2], 11, 11, 15, 22, A, 'cfc8b8', 'a35c43')
    X, Z = -1051, -3942                          # the stack
    m.prism(circle(X, Z, 12.5, 16), 0, 9, 'c9c5ba', smooth=True, top='b0ac9f')
    r = lambda y: 8.6-2.5*y/150
    prof = [9, 30, 45, 90, 93, 122, 142, 144, 146, 148, 150]; cols = ['c4c1b8', 'e2dfd5', 'f0ede4', 'b4432f', 'c9bdb2', 'b9aaa2', 'd2523b', 'f2efe8', 'd2523b', 'f2efe8']
    revolve(m, X, Z, [(r(y)*(1.03 if 90 <= y <= 93 else 1), y) for y in prof], cols, 24)
    for y in (90, 120, 141): revolve(m, X, Z, [(r(y), y-.6), (r(y)+1.5, y), (r(y)+1.5, y+1), (r(y), y+1)], '9c948a', 16)
    m.disc((X,149,Z), r(150)-.1, 'y', '3a3733', n=24)
    for a in (0, 2.1, 4.2): m.tube((X+2.6*cos(a),148,Z+2.6*sin(a)), (X+2.6*cos(a),153.5,Z+2.6*sin(a)), 1.9, 'cfcbc2', n=10, caps=(False,False)); m.disc((X+2.6*cos(a),153.4,Z+2.6*sin(a)), 1.8, 'y', '2c2a28', n=10)
    for a in (.5, 2.6, 4.7): m.tube((X+(r(150)+.2)*cos(a),148.5,Z+(r(150)+.2)*sin(a)), (X+(r(150)+.2)*cos(a),149.6,Z+(r(150)+.2)*sin(a)), .4, 'ff5040', TAIL, n=5)
    T = (-1078, -3935)
    m.prism(circle(-1034, -3981, 11, 20), 0, 12, 'cbbb9c', smooth=True, top='d8caac')
def great_synagogue(m):
    a = -.354+pi/2*0; F = frame(-1677.6, 622.3, .353-0); ang = .353*-1; F = frame(-1677.6, 622.3, ang)
    r = [(-1689.0,653.0),(-1650.2,638.8),(-1666.9,591.6),(-1706.4,605.9)]; r = ccw(r)
    e = max(range(4), key=lambda i: dist(r[i], r[(i+1) % 4])); W, S = 'ebe6da', 'd9d1bf'
    m.prism(grow(r, 1), 0, .8, 'cfc7b5', top='d8d0be'); body = grow(r, -4.6)
    tower(m, body, .8, 16.2, 1, S, S, .98, .985)
    for i in range(4):                          # arched windows on the hall, then the tall outer colonnade
        A, B = body[i], body[(i+1) % 4]; L = dist(A, B); n = outward(A, B); k = round(L/6.2)
        for j in range(k):
            t = (j+.5)/k; c = lerp2(A, B, t); d = ((B[0]-A[0])/L, (B[1]-A[1])/L)
            for hw, y0, y1, col, part, o in ((1.45, 6.2, 11.4, 'efe9dc', FIXED, .06), (1.1, 6.6, 11.3, '4a5560', BAND, .1)):
                m.facing([(c[0]+d[0]*u+n[0]*o, y, c[1]+d[1]*u+n[1]*o) for u, y in [(-hw,y0),(hw,y0),(hw,y1)]+[(hw*cos(pi*q/6),y1+hw*sin(pi*q/6)) for q in range(1,6)]+[(-hw,y1)]], (n[0],0,n[1]), col, part)
            m.facing([(c[0]+d[0]*u+n[0]*.1, y, c[1]+d[1]*u+n[1]*.1) for u, y in ((-1,1),(1,1),(1,4.4),(-1,4.4))], (n[0],0,n[1]), '5e4d3f')
    H = 18.4; inner = grow(r, -5.2)
    for i in range(4):
        A, B = r[i], r[(i+1) % 4]; L = dist(A, B); n = outward(A, B); d = ((B[0]-A[0])/L, (B[1]-A[1])/L); k = round(L/4.5); s = L/k
        P = lambda u, v, y: (A[0]+d[0]*u-n[0]*v, y, A[1]+d[1]*u-n[1]*v)
        for j in range(k):
            u0 = j*s
            for side, o in ((0, 1), (.9, -1)):   # arcade face with round heads, both sides
                q = 6; R0 = s/2-.32; yc = H-1-R0
                arc = [(u0+s/2-R0*cos(pi*w/q), yc+R0*sin(pi*w/q)) for w in range(q+1)]; no = mul((n[0],0,n[1]), o)
                for (p0, y0), (p1, y1) in zip(arc, arc[1:]): m.facing((P(p0,side,y0), P(p1,side,y1), P(p1,side,H), P(p0,side,H)), no, W)
                m.facing((P(u0,side,yc), P(u0+.32,side,yc), P(u0+.32,side,H), P(u0,side,H)), no, W); m.facing((P(u0+s-.32,side,yc), P(u0+s,side,yc), P(u0+s,side,H), P(u0+s-.32,side,H)), no, W)
            for (p0, y0), (p1, y1) in zip(arc, arc[1:]): m.facing((P(p0,0,y0), P(p1,0,y1), P(p1,.9,y1), P(p0,.9,y0)), (0,-1,0), 'cfc9bb')
            c = P(u0, .45, 0); m.prism(rect(c[0], c[2], .62, .9, atan2_(d)), .8, H-1-R0, W, top=False)
            if 0 < j < k-1 or True:              # round roof openings, one per bay
                c = P(u0+s/2, 2.95, 0)
                if 1 <= j < k-1: m.disc((c[0],H+.62,c[2]), 1.55, 'y', '6f6a60', n=12); m.disc((c[0],H+.66,c[2]), 1.95, 'y', 'f6f2e8', n=12, r0=1.5)
    m.prism(grow(r, .25), H, H+.6, 'f3efe4', bottom=True, top='e9e4d7')
    m.prism(grow(r, -5.6), H+.6, H+1.3, 'f1ede2', top='e3ded0')
    c = (-1675.8, 625.1); y = H+1.3
    m.prism(circle(*c, 10.9, 28), y, y+1.7, 'efe9dc', smooth=True, top='e3ded0')
    for i in range(28): t = 2*pi*(i+.5)/28; p = (c[0]+10.95*cos(t), c[1]+10.95*sin(t)); u = (-sin(t)*.55, cos(t)*.55); m.facing([(p[0]+u[0]*q,yy,p[1]+u[1]*q) for q, yy in ((-1,y+.4),(1,y+.4),(1,y+1.3),(-1,y+1.3))], (cos(t),0,sin(t)), '4a5560', BAND)
    dome(m, *c, 10.5, y+1.7, 6.4, ['8c6350', '93695a', '8a6251', '9a7060', 'a0776a'], 28, 5); m.tube((c[0],y+8,c[1]), (c[0],y+10,c[1]), .12, 'b99a4f', n=4)
def atan2_(d):
    from math import atan2; return atan2(d[1], d[0])
def hassan_bek(m):
    a = 25.5*pi/180; S, L, D = 'd8bd92', 'e6d2ad', 'c2a57b'; c = (-2511, 410); F = frame(*c, a); g = Rng(3)
    def arch(mid, d, n, hw, y0, y1, col, part, o):
        m.facing([(mid[0]+d[0]*u+n[0]*o, y, mid[1]+d[1]*u+n[1]*o) for u, y in [(-hw,y0),(hw,y0),(hw,y1)]+[(hw*cos(pi*q/6),y1+hw*sin(pi*q/6)) for q in range(1,6)]+[(-hw,y1)]], (n[0],0,n[1]), col, part)
    def hall(r, h, k=0, deck='ece4d2'):
        r = ccw(r)
        for i in range(4):
            A, B = r[i], r[(i+1) % 4]; LL = dist(A, B); n = outward(A, B); d = ((B[0]-A[0])/LL, (B[1]-A[1])/LL); C = 7
            for j in range(C): m.quad((B[0],h*j/C,B[1]), (A[0],h*j/C,A[1]), (A[0],h*(j+1)/C,A[1]), (B[0],h*(j+1)/C,B[1]), [S, 'dcc398', 'd3b78b'][j % 3])
            q = max(1, round(LL/7.4)) if k else 0
            for j in range(q):                  # twin arches, a rosette above, buttresses between
                mid = lerp2(A, B, (j+.5)/q)
                for u in (-1.25, 1.25): p = (mid[0]+d[0]*u, mid[1]+d[1]*u); arch(p, d, n, 1.05, 1.6, 4.4, L, FIXED, .06); arch(p, d, n, .78, 1.8, 4.4, '39454a', BAND, .1)
                for rr, col, part, o in ((.85, L, FIXED, .06), (.55, '39454a', BAND, .1)): m.facing([(mid[0]+d[0]*rr*cos(w*pi/5)+n[0]*o, 6.7+rr*sin(w*pi/5), mid[1]+d[1]*rr*cos(w*pi/5)+n[1]*o) for w in range(10)], (n[0],0,n[1]), col, part)
            for j in range(q+1 if q else 0): pier(m, A, B, min(max(j/q, .5/LL), 1-.5/LL), .9, .4, 0, h-1.1, L, cap=True)
        m.prism(grow(r, .25), h, h+.35, L, bottom=True, top=False); roof(m, grow(r, .1), h+.35, .8, .5, L, deck)
    hall(rect(*c, 24, 17.5, a), 9, 1)
    dome(m, -2512.3, 408.6, 4.1, 10.6, 3.4, 'f5f2ea', 20, 5); m.prism(circle(-2512.3, 408.6, 4.3, 20), 9.3, 10.6, L, smooth=True); m.tube((-2512.3,13.9,408.6), (-2512.3,15.6,408.6), .1, 'c9a24a', n=4)
    p = F(9.5, 0, -5.5); dome(m, p[0], p[2], 1.7, 10.2, 1.5, 'f5f2ea', 12, 3); m.prism(circle(p[0], p[2], 1.8, 12), 9.3, 10.2, L, smooth=True)
    q = F(1, 0, -21.5); hall(rect(q[0], q[2], 27, 8.5, a), 6.5, 0); q = F(15.2, 0, -14.5); hall(rect(q[0], q[2], 5, 9, a), 5, 0, 'c98f5c')
    for u, v, w, d in ((-12.2,-13,.6,10), (12.2,-10.8,.6,5)): q = F(u, 0, v); block(m, q[0], q[2], w, d, 0, 4.4, a, S, L)
    m.prism(rect(*[F(0,0,-13)[i] for i in (0, 2)], 24, 9, a), 0, .3, D, top='d9cbb0')
    X, Z = -2509, 389.5                          # minaret: square foot, octagon shaft, balcony, lantern
    m.prism(rect(X, Z, 4, 4, a), 0, 11, S, top=L)
    revolve(m, X, Z, [(1.95,11),(1.75,24)], S, 8, smooth=False, a0=a)
    for y in (15, 20): revolve(m, X, Z, [(2.05,y),(2.05,y+.4)], L, 8, smooth=False, a0=a)
    revolve(m, X, Z, [(1.75,24),(2.9,25.6),(2.9,26)], [L, L], 8, smooth=False, a0=a); m.disc((X,26,Z), 2.9, 'y', L, n=8)
    for i in range(8): t = a+2*pi*i/8; m.tube((X+2.6*cos(t),26,Z+2.6*sin(t)), (X+2.6*cos(t),28.6,Z+2.6*sin(t)), .14, '4e7a6a', n=4)
    revolve(m, X, Z, [(2.7,26),(2.7,27)], '4e7a6a', 8, smooth=False, a0=a); revolve(m, X, Z, [(1.5,26),(1.5,28.6)], '4a5157', 8, BAND, smooth=False, a0=a)
    m.prism(circle(X, Z, 3, 8, a), 28.6, 29, L, bottom=True); revolve(m, X, Z, [(2,29),(1.7,30.2),(1.4,32),(1.1,32.6),(.9,33.6),(.35,34.6),(.05,35)], [L,S,S,L,S,L], 8, smooth=False, a0=a)
    m.tube((X,35,Z), (X,37.6,Z), .1, 'c9a24a', n=4)

def central_bus_station(m):
    """Buses use the sixth and seventh floors, out in the open around the halls. The lanes and ramps themselves come with the streets, just above these floors."""
    A, B = 8.85, 15.45; G = ['56636b', '4c5860', '61707a']
    for i, p in enumerate(R['cbs_1']): tower(m, p, 0, A, 3, 'cfc8b8', G, .34, .74, bay=8, pw=1.5, pd=.7, seg=8, rng=Rng(31+i)); m.cap(p, A, 'bdb8ad')
    for i, p in enumerate(R['cbs_2']): tower(m, p, A, B, 2, 'd6cfbf', G, .3, .72, bay=9, pw=1.1, pd=.45, seg=9, rng=Rng(41+i)); m.cap(p, B, 'c4bfb4')
    for i, (p, h) in enumerate(zip(R['cbs_3'], (21.5, 25.5))):
        tower(m, p, B, h, 2, 'e0d9c9', ['5a7480', '6a8590', '4f6873'], .22, .78, bay=5.5, pw=.7, pd=.4, seg=5.5, rng=Rng(51+i)); roof(m, p, h, 1.2, .8, 'ebe5d7', 'c9c3b6')
    # The long hall is lit from above, with plant between the skylights.
    F = frame(-1010, 1530.5, .319)
    for u in range(-60, 61, 20):
        q = F(u, 0, 0); m.prism(rect(q[0], q[2], 13, 8, .319), 25.5, 27, 'e9e4d8', top='86a9b8'); q = F(u+10, 0, -6 if u % 40 else 6); block(m, q[0], q[2], 4.5, 3.4, 25.5, 27.8, .319, 'd2ccbf', 'a9a599')
    c = (-918, 1562); revolve(m, *c, [(13, 25.5), (13, 28), (10, 28.8)], ['ebe5d7', 'e4ded0'], 20); dome(m, *c, 10, 28.8, 2.8, '86a9b8', 20, 3)
    F = frame(-934, 1690, 1.80)
    for u in (-50, -18, 14, 46): q = F(u, 0, 3); m.prism(rect(q[0], q[2], 11, 6, 1.80), 21.5, 22.8, 'e9e4d8', top='86a9b8')
    for p in R['cbs_p']: m.cap(p, A+.06, '93918d')
    for p in R['cbs_c']:                         # bays: an island with a canopy on posts
        m.prism(p, A+.06, A+.3, 'e0dbcf', top='d9d4c8'); t = grow(p, 1); m.prism(t, A+4.6, A+5, 'f1eee6', top='eceae3', bottom=True)
        xs = [q[0] for q in p]; a, b = min(p), max(p); L = dist(a, b); cx, cz = sum(xs)/len(p), sum(q[1] for q in p)/len(p); n = max(2, round(L/11))
        for k in range(n+1): q = lerp2((cx-cos(.319)*(L/2-3), cz-sin(.319)*(L/2-3)), (cx+cos(.319)*(L/2-3), cz+sin(.319)*(L/2-3)), k/n); m.tube((q[0], A+.2, q[1]), (q[0], A+4.7, q[1]), .16, '9aa0a3', n=5)

ALL = [  # name, builder, origin, title
    ('azrieli-round', azrieli_round, (150.7,-497)), ('azrieli-triangle', azrieli_triangle, (165,-425)), ('azrieli-square', azrieli_square, (222.2,-503.4)), ('azrieli-mall', azrieli_mall, (184,-520)),
    ('azrieli-spiral', azrieli_spiral, (234,-645.5)), ('azrieli-sarona', azrieli_sarona, (-106,-224)), ('marganit', marganit, (-214,-548)), ('shalom-meir', shalom_meir, (-1914,641.5)),
    ('moshe-aviv', moshe_aviv, (1296.3,-1490)), ('exchange-offices', exchange_offices, (1403,-1412)), ('exchange-homes', exchange_homes, (1390,-1378)), ('diamond-tower', diamond_tower, (1145,-1541)),
    ('bloomfield', bloomfield, (-2681.5,2021.7)), ('jaffa-clock-tower', clock_tower, (-3181.5,1659.5)), ('habima', habima, (-1034,-310)), ('tel-aviv-museum', museum, (-362,-830)),
    ('dizengoff-center', dizengoff_center, (-1420,-585)), ('reading', reading, (-1080,-3850)), ('great-synagogue', great_synagogue, (-1677.6,622.3)), ('hassan-bek', hassan_bek, (-2508,402)),
    ('central-bus-station', central_bus_station, (-985,1600))]
if __name__ == '__main__':
    os.makedirs(os.path.join(OUT, 'landmarks'), exist_ok=True); want = sys.argv[1:]; path = os.path.join(OUT, 'landmarks.json')
    old = {e['name']: e for e in json.load(open(path))} if want and os.path.exists(path) else {}; out = []
    for name, build, (ox, oz) in ALL:
        if want and name not in want: out.append(old[name]); continue
        m = Mesh(); build(m); seam(m)
        m.f = [([(p[0]-ox, p[1], p[2]-oz) for p in pts], n, c, part) for pts, n, c, part in m.f]
        m.save(os.path.join(OUT, 'landmarks', name+'.glb'), name, small_normals=True)
        out.append(dict(name=name, file=f'models/landmarks/{name}.glb', x=ox, z=oz, rotation=0, height=round(max(p[1] for f in m.f for p in f[0]), 1), replaces=FP['replaces'][name]))
    json.dump(out, open(path, 'w'), indent=1); print(len(out), 'landmarks', round(sum(os.path.getsize(os.path.join(OUT, 'landmarks', e['name']+'.glb')) for e in out)/1024), 'KB')
