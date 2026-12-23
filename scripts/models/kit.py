"""Small mesh kit for Little Tel Aviv models. Metres, y up, nose toward +x, right side +z.
Every face carries a colour (sRGB hex in, linear COLOR_0 out) and a _PART number.
Pure Python, so it runs under Blender's Python and under plain python3 alike."""
import json, math, struct
from math import pi, sin, cos, sqrt, hypot, floor, ceil

FIXED, TINT, GLASS, HEAD, TAIL, DISPLAY, INSIDE, BAND = range(8)

def lin(h, k=1.0):
    if not isinstance(h, str): return h
    h = h.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i+2], 16)/255
        out.append(min(1.0, (c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4)*k))
    return tuple(out)
def add(a, b): return (a[0]+b[0], a[1]+b[1], a[2]+b[2])
def sub(a, b): return (a[0]-b[0], a[1]-b[1], a[2]-b[2])
def mul(a, k): return (a[0]*k, a[1]*k, a[2]*k)
def cross(a, b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def dot(a, b): return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
def unit(a):
    l = sqrt(dot(a, a)) or 1.0
    return (a[0]/l, a[1]/l, a[2]/l)
def mix(a, b, t):
    if isinstance(a, (tuple, list)): return tuple(x+(y-x)*t for x, y in zip(a, b))
    return a+(b-a)*t
def interp(table, t):
    """Piecewise linear lookup in [(t, value), ...]; value may be a tuple."""
    if t <= table[0][0]: return table[0][1]
    for (a, u), (b, v) in zip(table, table[1:]):
        if t <= b: return mix(u, v, (t-a)/(b-a))
    return table[-1][1]

class Mesh:
    def __init__(self): self.f = []      # (points, normals or None, colour, part)

    def poly(self, pts, col, part=FIXED, n=None):
        pts = [tuple(p) for p in pts]
        q = [p for i, p in enumerate(pts) if max(abs(a-b) for a, b in zip(p, pts[i-1])) > 1e-5]
        if len(q) != len(pts):
            if n: n = [m for i, m in enumerate(n) if max(abs(a-b) for a, b in zip(pts[i], pts[i-1])) > 1e-5]
            pts = q
        if len(pts) >= 3: self.f.append((pts, n, lin(col), part))
    def quad(self, a, b, c, d, col, part=FIXED, n=None): self.poly((a, b, c, d), col, part, n)
    def facing(self, pts, toward, col, part=FIXED):
        n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))
        self.poly(pts if dot(n, toward) > 0 else pts[::-1], col, part)

    def box(self, x0, x1, y0, y1, z0, z1, col, part=FIXED, skip='', top=None):
        """skip: letters from l r (x- x+), d u (y- y+), b f (z- z+)."""
        A = lambda i, j, k: ((x0, x1)[i], (y0, y1)[j], (z0, z1)[k])
        for key, idx in dict(l=((0,0,0),(0,0,1),(0,1,1),(0,1,0)), r=((1,0,1),(1,0,0),(1,1,0),(1,1,1)),
                             d=((0,0,0),(1,0,0),(1,0,1),(0,0,1)), u=((0,1,1),(1,1,1),(1,1,0),(0,1,0)),
                             b=((1,0,0),(0,0,0),(0,1,0),(1,1,0)), f=((0,0,1),(1,0,1),(1,1,1),(0,1,1))).items():
            if key not in skip: self.quad(*(A(*i) for i in idx), top if key == 'u' and top else col, part)

    def pod(self, x0, x1, y0, y1, z0, z1, col, part=FIXED, c=.06, cx=None, top=None):
        """A box with chamfered top edges and no bottom: reads as a soft bevel under light."""
        cx = c if cx is None else cx
        lo = [(x0,z0),(x0,z1),(x1,z1),(x1,z0)]; hi = [(x0+cx,z0+c),(x0+cx,z1-c),(x1-cx,z1-c),(x1-cx,z0+c)]
        for i in range(4):
            a, b, p, q = lo[i], lo[(i+1)%4], hi[i], hi[(i+1)%4]
            self.quad((a[0],y0,a[1]),(b[0],y0,b[1]),(b[0],y1-c,b[1]),(a[0],y1-c,a[1]), col, part)
            self.quad((a[0],y1-c,a[1]),(b[0],y1-c,b[1]),(q[0],y1,q[1]),(p[0],y1,p[1]), col, part)
        self.quad(*((x,y1,z) for x, z in hi), top or col, part)

    def tube(self, a, b, r, col, part=FIXED, n=6, r1=None, caps=(False, True), smooth=True):
        r1 = r if r1 is None else r1
        w = unit(sub(b, a)); u = unit(cross(w, (0,1,0) if abs(w[1]) < .9 else (1,0,0))); v = cross(w, u)
        d = [add(mul(u, cos(2*pi*i/n)), mul(v, sin(2*pi*i/n))) for i in range(n)]
        A = [add(a, mul(e, r)) for e in d]; B = [add(b, mul(e, r1)) for e in d]
        for i in range(n):
            j = (i+1)%n
            self.quad(A[i], A[j], B[j], B[i], col, part, [d[i], d[j], d[j], d[i]] if smooth else None)
        if caps[0]: self.poly(A[::-1], col, part)
        if caps[1]: self.poly(B, col, part)

    def disc(self, c, r, axis, col, part=FIXED, n=12, r0=0):
        """Flat disc or ring facing axis ('y', 'z', '-z', 'x', '-x')."""
        def P(k, i):
            a = 2*pi*i/n; u, v = k*cos(a), k*sin(a)
            return {'y': (c[0]+u, c[1], c[2]-v), 'z': (c[0]+u, c[1]+v, c[2]), '-z': (c[0]-u, c[1]+v, c[2]),
                    'x': (c[0], c[1]+v, c[2]-u), '-x': (c[0], c[1]+v, c[2]+u)}[axis]
        if r0:
            for i in range(n): self.quad(P(r0,i), P(r,i), P(r,i+1), P(r0,i+1), col, part)
        else: self.poly([P(r, i) for i in range(n)], col, part)

    def prism(self, ring, y0, y1, col, part=FIXED, top=None, bottom=False, toppart=None, smooth=False):
        """Extrude a plan ring [(x,z)...] upward. Winding does not matter. Ring may be concave (see cap)."""
        ring = ccw(ring); n = len(ring)
        nr = None
        if smooth:
            e = [unit((ring[(i+1)%n][1]-ring[i][1], 0, -(ring[(i+1)%n][0]-ring[i][0]))) for i in range(n)]
            nr = [unit(add(e[i-1], e[i])) for i in range(n)]
        for i in range(n):
            (ax, az), (bx, bz) = ring[i], ring[(i+1)%n]
            if y1 > y0: self.quad((bx,y0,bz),(ax,y0,az),(ax,y1,az),(bx,y1,bz), col, part, [mul(nr[(i+1)%n],-1), mul(nr[i],-1), mul(nr[i],-1), mul(nr[(i+1)%n],-1)] if smooth else None)
        if top is not False: self.cap(ring, y1, top or col, part if toppart is None else toppart)
        if bottom: self.cap(ring, y0, col, part, down=True)

    def cap(self, ring, y, col, part=FIXED, down=False):
        for t in ears(ccw(ring)):
            pts = [(x, y, z) for x, z in t]
            self.facing(pts, (0, -1 if down else 1, 0), col, part)

    def merge(self, other, at=(0,0,0), yaw=0, flipx=False):
        c, s = cos(yaw), sin(yaw)
        T = lambda p: (p[0]*c+p[2]*s, p[1], -p[0]*s+p[2]*c)
        for pts, n, col, part in other.f:
            self.f.append(([add(T(p), at) for p in pts], n and [T(m) for m in n], col, part))

    def arrays(self):
        order = {INSIDE: 0, GLASS: 2}     # interior first, glass last: a see-through glass pass then needs no sorting
        V, key, I = [], {}, []
        for pts, n, col, part in sorted(self.f, key=lambda f: order.get(f[3], 1)):
            if n is None:
                m = (0,0,0)
                for i in range(1, len(pts)-1): m = add(m, cross(sub(pts[i], pts[0]), sub(pts[i+1], pts[0])))
                n = [unit(m)]*len(pts)
            c = tuple(int(round(x*255)) for x in col[:3])+(int(col[3]*255) if len(col) > 3 else 178 if part == GLASS else 255,)
            ids = []
            for p, m in zip(pts, n):
                m = unit(m)
                k = (tuple(round(x, 4) for x in p), tuple(round(x, 2) for x in m), c, part)
                if k not in key: key[k] = len(V); V.append((p, m, c, float(part)))
                ids.append(key[k])
            if len(ids) == 4 and dot(cross(sub(pts[1],pts[0]),sub(pts[2],pts[0])), cross(sub(pts[2],pts[0]),sub(pts[3],pts[0]))) < 0:
                ids = ids[1:]+ids[:1]
            for i in range(1, len(ids)-1):
                if len({ids[0], ids[i], ids[i+1]}) == 3: I += [ids[0], ids[i], ids[i+1]]
        return V, I

    def loop(self, rings, cols, parts, smooth=True):
        """Closed plan rings [(x, y, z)...] joined in order; each strip faces out of the solid it wraps."""
        for A, B, col, part in zip(rings, rings[1:], cols, parts):
            n = len(A)
            for i in range(n):
                j = (i+1) % n; self.quad(A[j], A[i], B[i], B[j], col, part)

    @property
    def tris(self): return len(self.arrays()[1])//3

    def save(self, path, name, small_normals=False):
        """small_normals stores NORMAL as signed bytes (KHR_mesh_quantization, built into three's GLTFLoader)."""
        V, I = self.arrays(); nv = len(V)
        small = nv < 65536
        blobs = [b''.join(struct.pack('<3f', *v[0]) for v in V), b''.join(struct.pack('<4b', *(round(c*127) for c in v[1]), 0) if small_normals else struct.pack('<3f', *v[1]) for v in V),
                 b''.join(struct.pack('<4B', *v[2]) for v in V), b''.join(struct.pack('<f', v[3]) for v in V),
                 struct.pack('<%d%s' % (len(I), 'H' if small else 'I'), *I)]
        views, at = [], 0
        for i, b in enumerate(blobs):
            views.append(dict(buffer=0, byteOffset=at, byteLength=len(b), target=34962 if i < 4 else 34963, **(dict(byteStride=4) if i == 1 and small_normals else {}))); at += len(b)
        data = b''.join(blobs); data += b'\0'*(-len(data) % 4)
        lo = [min(v[0][i] for v in V) for i in range(3)]; hi = [max(v[0][i] for v in V) for i in range(3)]
        f32 = lambda xs: [struct.unpack('<f', struct.pack('<f', x))[0] for x in xs]
        g = dict(asset=dict(version='2.0', generator='tlv-live scripts/models'), scene=0, scenes=[dict(nodes=[0])],
                 nodes=[dict(mesh=0, name=name)], buffers=[dict(byteLength=len(data))], bufferViews=views,
                 materials=[dict(name=name, pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=.55))],
                 meshes=[dict(name=name, primitives=[dict(attributes=dict(POSITION=0, NORMAL=1, COLOR_0=2, _PART=3), indices=4, material=0)])],
                 accessors=[dict(bufferView=0, componentType=5126, count=nv, type='VEC3', min=f32(lo), max=f32(hi)),
                            dict(bufferView=1, componentType=5120, normalized=True, count=nv, type='VEC3') if small_normals else dict(bufferView=1, componentType=5126, count=nv, type='VEC3'),
                            dict(bufferView=2, componentType=5121, normalized=True, count=nv, type='VEC4'),
                            dict(bufferView=3, componentType=5126, count=nv, type='SCALAR'),
                            dict(bufferView=4, componentType=5123 if small else 5125, count=len(I), type='SCALAR')])
        if small_normals: g['extensionsUsed'] = g['extensionsRequired'] = ['KHR_mesh_quantization']
        j = json.dumps(g, separators=(',', ':')).encode(); j += b' '*(-len(j) % 4)
        with open(path, 'wb') as o:
            o.write(struct.pack('<4sII', b'glTF', 2, 28+len(j)+len(data))+struct.pack('<I4s', len(j), b'JSON')+j+struct.pack('<I4s', len(data), b'BIN\0')+data)
        print(f'{name:22s} {len(I)//3:5d} tris {nv:6d} verts {(28+len(j)+len(data))/1024:7.1f} KB  x {lo[0]:.2f}..{hi[0]:.2f}  y {lo[1]:.2f}..{hi[1]:.2f}  z {lo[2]:.2f}..{hi[2]:.2f}')
        return len(I)//3

def roundrect(x0, x1, z0, z1, r, y, n=3):
    """Plan ring with rounded corners, in positive (x to z) order."""
    out = []
    for cx, cz, a in ((x1-r,z1-r,0),(x0+r,z1-r,1),(x0+r,z0+r,2),(x1-r,z0+r,3)):
        out += [(cx+r*cos((a+i/n)*pi/2), y, cz+r*sin((a+i/n)*pi/2)) for i in range(n+1)]
    return out
def area(r): return sum(a[0]*b[1]-b[0]*a[1] for a, b in zip(r, r[1:]+r[:1]))/2
def ccw(r):
    r = [tuple(p) for p in r]
    if r[0] == r[-1]: r = r[:-1]
    return r if area(r) > 0 else r[::-1]
def ears(r):
    """Ear clipping for a simple ring in positive order."""
    r = list(r); out = []; guard = 0
    turn = lambda a, b, c: (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    while len(r) > 3 and guard < 5000:
        guard += 1; best = None
        for i in range(len(r)):
            a, b, c = r[i-1], r[i], r[(i+1) % len(r)]
            if turn(a, b, c) <= 1e-9: continue
            if any(p not in (a, b, c) and turn(a,b,p) >= -1e-9 and turn(b,c,p) >= -1e-9 and turn(c,a,p) >= -1e-9 for p in r): continue
            q = min(hypot(b[0]-a[0], b[1]-a[1]), hypot(c[0]-b[0], c[1]-b[1]))/max(hypot(c[0]-a[0], c[1]-a[1]), 1e-6)
            if best is None or q > best[0]: best = (q, i)
        if best is None: 
            i = next((i for i in range(len(r)) if abs(turn(r[i-1], r[i], r[(i+1)%len(r)])) <= 1e-9), 0)
            r.pop(i); continue
        i = best[1]; out.append((r[i-1], r[i], r[(i+1) % len(r)])); r.pop(i)
    if len(r) == 3: out.append(tuple(r))
    return out

GLYPH = {'R': '11110 10001 10001 11110 10100 10010 10001', '1': '00100 01100 00100 00100 00100 00100 01110'}
def runs(ch):
    """Pixel glyph as horizontal runs (column, row from the top, length)."""
    for r, row in enumerate(GLYPH[ch].split()):
        c = 0
        while c < 5:
            if row[c] == '1':
                n = 1
                while c+n < 5 and row[c+n] == '1': n += 1
                yield c, r, n
                c += n
            else: c += 1
# Square Hebrew letters as (width, strokes); a stroke is (x0, x1, y0, y1) with x from the left and the letter one unit tall.
K_ = .17
HEB = {'א': (.72, [(0,.2,.78,1), (.14,.34,.6,.82), (.28,.48,.4,.62), (.42,.6,.2,.42), (.54,.72,0,.24), (.5,.66,.62,1), (.04,.2,0,.4), (.1,.26,.34,.5)]),
       'ב': (.74, [(.04,.58,.83,1), (.41,.58,.17,.83), (0,.74,0,.17)]), 'ג': (.5, [(.06,.4,.83,1), (.23,.4,.3,.83), (.33,.5,0,.36), (0,.17,0,.2), (.12,.3,.12,.34)]),
       'ד': (.62, [(0,.62,.83,1), (.38,.55,0,.83)]), 'ה': (.66, [(0,.66,.83,1), (.49,.66,0,.83), (0,.17,0,.58)]), 'ו': (.2, [(0,.2,0,1)]),
       'י': (.2, [(0,.2,.5,1)]), 'ל': (.58, [(0,.17,.83,1.32), (0,.58,.83,1), (.41,.58,.42,.83), (.24,.41,0,.46)]),
       'מ': (.7, [(0,.17,0,1), (.17,.7,.83,1), (.53,.7,0,.83), (.3,.53,0,.17)]), 'ם': (.66, [(0,.66,.83,1), (0,.17,0,.83), (.49,.66,0,.83), (.17,.49,0,.17)]),
       'ק': (.66, [(0,.66,.83,1), (.49,.66,.35,.83), (0,.17,-.3,.6)]), 'ר': (.6, [(0,.6,.83,1), (.43,.6,0,.83)]),
       'ש': (.8, [(0,.17,.17,1), (.63,.8,.17,1), (.315,.485,.17,1), (0,.8,0,.17)]), 'ת': (.7, [(.04,.7,.83,1), (.53,.7,0,.83), (.1,.27,.17,.83), (0,.27,0,.17)])}
def lettering(width, h, text):
    """A Hebrew sign as strokes (u0, u1, v0, v1), read right to left from u = 0. Letters shrink to fit the width."""
    gap, space = .2, .42; total = sum(space if c == ' ' else HEB[c][0]+gap for c in text)-gap
    k = width/total; u = 0; out = []
    for c in text:
        if c == ' ': u += space*k; continue
        w, st = HEB[c]; out += [(u+(w-b)*k, u+(w-a)*k, y0*h, y1*h) for a, b, y0, y1 in st]; u += (w+gap)*k
    return out
