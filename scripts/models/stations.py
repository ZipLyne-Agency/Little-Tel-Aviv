"""What stands at the stations: the Red Line street shelter, the canopy over a railway platform, the overhead line pole,
and Elifelet's white fabric roof. x runs along the track, +z faces it, y is up from the platform (from the street for Elifelet).
Elifelet follows the architects' published design: 20 m wide V-shaped fabric channels hung between raking arms."""
import os
from kit import *

STEEL, WHITE, DARK, RED, WARM = '6d7378', 'eceae4', '2b3036', 'd3122f', 'fff1d2'

def shelter():
    m = Mesh(); L = 4.6
    # A thin roof on two posts, its edge in the line's red, with light underneath.
    m.box(-L, L, 2.78, 2.92, -1.5, 1.25, WHITE, skip='d'); m.quad((-L,2.78,-1.5), (L,2.78,-1.5), (L,2.78,1.25), (-L,2.78,1.25), WARM, INSIDE)
    m.box(-L, L, 2.76, 2.94, 1.25, 1.31, RED); m.box(-L, L, 2.92, 2.99, -1.5, -1.36, STEEL, skip='d')
    for x in (-3.4, 0, 3.4):
        m.box(x-.07, x+.07, 0, 2.78, -1.12, -.98, DARK, skip='du'); m.poly([(x-.05,2.5,-1.0),(x-.05,2.78,-1.0),(x-.05,2.78,.2)], DARK); m.poly([(x+.05,2.5,-1.0),(x+.05,2.78,.2),(x+.05,2.78,-1.0)], DARK)
    for a, b in ((-3.33, -.07), (.07, 3.33)):
        for z, s in ((-1.03, -1), (-1.02, 1)): m.facing([(a,.35,z),(b,.35,z),(b,2.35,z),(a,2.35,z)], (0,0,s), (*lin('9fb8c0'), .42), GLASS)
        m.box(a+.4, b-.4, .42, .5, -.92, -.5, 'a9855c'); m.box(a+.6, a+.68, 0, .42, -.85, -.55, STEEL, skip='du'); m.box(b-.68, b-.6, 0, .42, -.85, -.55, STEEL, skip='du')
    # Name board at one end.
    m.box(5.3, 5.42, 0, 3.1, -.5, .5, DARK, skip='d'); m.box(5.28, 5.44, 2.45, 2.95, -.42, .42, RED, DISPLAY); m.box(5.28, 5.44, 1.2, 2.3, -.42, .42, 'f3f1ec', INSIDE)
    return m

def sign(m, x, z):
    """The stop's sign on its pole."""
    m.tube((x,0,z), (x,3.1,z), .05, STEEL, n=6); m.box(x-.05, x+.05, 2.3, 3.05, z-.3, z+.3, 'f2b81c', DISPLAY); m.box(x-.055, x+.055, 2.36, 2.72, z-.24, z+.24, '1f56b8', DISPLAY); m.box(x-.04, x+.04, 1.1, 1.75, z-.2, z+.2, 'f3f1ec')
def busstop():
    """A city bus shelter: flat roof, glass at the back and one end, bench, lit poster."""
    m = Mesh(); L = 2.1; m.box(-L, L, 2.42, 2.56, -.75, .8, 'e6e4de', skip='d'); m.quad((-L,2.42,-.75), (L,2.42,-.75), (L,2.42,.8), (-L,2.42,.8), WARM, INSIDE); m.box(-L-.02, L+.02, 2.4, 2.58, .8, .85, '3a4046')
    for x in (-L+.08, 0, L-.08): m.box(x-.04, x+.04, 0, 2.42, -.72, -.64, DARK, skip='du')
    for s, z in ((-1, -.69), (1, -.67)): m.facing([(-L+.1,.25,z),(.75,.25,z),(.75,2.2,z),(-L+.1,2.2,z)], (0,0,s), (*lin('9fb8c0'), .42), GLASS)
    m.box(L-.12, L-.02, .2, 2.2, -.7, .55, DARK); m.box(L-.135, L-.005, .3, 2.1, -.62, .47, 'e9d9b8', DISPLAY)
    m.box(-1.6, .5, .42, .49, -.55, -.15, 'a9855c')
    for x in (-1.4, .3): m.box(x-.03, x+.03, 0, .42, -.5, -.2, STEEL, skip='du')
    sign(m, -L-.7, .55); return m
def busflag():
    m = Mesh(); sign(m, 0, 0); return m

def canopy():
    """One 12 m bay of the wing roof along a railway platform."""
    m = Mesh(); L = 6; W = 3.1
    prof = [(-W, 4.35), (-W, 4.5), (0, 3.95), (W, 4.5), (W, 4.35), (0, 3.78)]
    for (z0, y0), (z1, y1), n, c, p in (((-W,4.5),(0,3.95),(0,1,0),WHITE,FIXED), ((0,3.95),(W,4.5),(0,1,0),WHITE,FIXED), ((-W,4.38),(0,3.8),(0,-1,0),WARM,INSIDE), ((0,3.8),(W,4.38),(0,-1,0),WARM,INSIDE)):
        m.facing([(-L,y0,z0),(L,y0,z0),(L,y1,z1),(-L,y1,z1)], n, c, p)
    for s in (-1, 1): m.facing([(-L,4.38,s*W),(L,4.38,s*W),(L,4.5,s*W),(-L,4.5,s*W)], (0,0,s), STEEL)
    for x in (-L, L):
        for s in (-1, 1): m.facing([(x,3.8,0),(x,4.38,s*W),(x,4.5,s*W),(x,3.95,0)], (x,0,0), STEEL)
    for k in range(-5, 6, 2):          # standing seams
        for s in (-1, 1): m.facing([(k-.04,3.97,0),(k+.04,3.97,0),(k+.04,4.52,s*W),(k-.04,4.52,s*W)], (0,1,0), 'cfcdc6')
    for x in (-3, 3):
        m.tube((x,0,0), (x,3.1,0), .15, STEEL, n=8, caps=(False,False))
        for s in (-1, 1): m.tube((x,2.7,0), (x,4.28,s*2.3), .09, STEEL, n=5, caps=(False,False))
    m.box(-1.5, 1.5, .42, .5, -.75, .75, 'a9855c'); m.box(-1.2, -1.1, 0, .42, -.5, .5, STEEL, skip='du'); m.box(1.1, 1.2, 0, .42, -.5, .5, STEEL, skip='du')
    m.box(-1.2, 1.2, 2.55, 3.0, -.06, .06, '1b3f7a', DISPLAY)
    return m

def mast():
    """Overhead line pole beside the track (at z = 0, the track's middle at z = 2.6)."""
    m = Mesh(); m.tube((0,0,0), (0,6.9,0), .13, 'b9bcbd', n=8, r1=.1); m.tube((0,0,0), (0,.35,0), .24, STEEL, n=8, caps=(False,True))
    m.tube((0,6.45,0), (0,6.05,3.0), .05, 'b9bcbd', n=5); m.tube((0,5.55,0), (0,6.02,2.7), .045, 'b9bcbd', n=5)
    for k in range(4): a = .3+k*.62; m.tube((0,6.42-a*.13,a), (0,5.6+(a+.31)*.17,a+.31), .025, 'b9bcbd', n=3, caps=(False,False))
    m.tube((0,6.05,2.45), (0,5.58,2.6), .03, DARK, n=4)
    return m

def elifelet(bays=9, B=7.4):
    m = Mesh(); H = 9.7; CONC = 'd9d6cf'; F = 'fbf8f0'; x0 = -bays*B/2
    arm = {1: (13.6, 10.4), -1: (12.6, 7.6)}
    for i in range(bays+1):
        x = x0+i*B
        for s in (1, -1):
            z1, y1 = arm[s]
            m.tube((x,0,s*(H-.2)), (x,3.6,s*H), .30, CONC, n=8, r1=.24, caps=(False,False))
            m.tube((x,3.5,s*H), (x,y1*.62,s*(H+(z1-H)*.42)), .26, CONC, n=8, r1=.2, caps=(False,False)); m.tube((x,y1*.62,s*(H+(z1-H)*.42)), (x,y1,s*z1), .2, CONC, n=8, r1=.1)
            m.tube((x,y1*.9,s*(z1-.2)), (x,.1,s*(H+1.5)), .035, STEEL, n=3, caps=(False,False))
        m.box(x-.2, x+.2, 3.5, 3.95, -H, H, CONC)
    for s in (1, -1): m.box(x0-.4, -x0+.4, 3.45, 3.95, s*H-.22, s*H+.22, CONC)
    z1, y1 = arm[1]; m.box(x0-.5, -x0+.5, y1-.55, y1+.05, z1-.12, z1+.12, 'cbbfa8')
    # Each bay is one sheet: a low line down its middle, two high edges, all sagging between the arms.
    U, V = 4, 9
    def at(i, u, v):                      # u from -1 to 1 across the bay, v from -1 to 1 across the trench
        k = abs(u); hi = arm[1][1]-.35 if v > 0 else arm[-1][1]-.3; reach = (H-.6)+(((arm[1][0] if v > 0 else arm[-1][0])-.7)-(H-.6))*k**1.6
        ridge = 6.0+(hi-6.0)*abs(v)**2.1; low = 4.25+.35*v*v
        return (x0+(i+.5)*B+u*B*.53, low+(ridge-low)*k**1.25+.02*(i % 2), v*reach)
    for i in range(bays):
        for a in range(-U, U):
            for b in range(-V, V):
                q = [at(i, a/U, b/V), at(i, (a+1)/U, b/V), at(i, (a+1)/U, (b+1)/V), at(i, a/U, (b+1)/V)]; m.facing(q, (0,1,0), F); m.facing([add(p, (0,-.03,0)) for p in q], (0,-1,0), WARM, INSIDE)
    return m

if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models')
    for n, f in (('shelter', shelter), ('busstop', busstop), ('busflag', busflag), ('canopy', canopy), ('mast', mast), ('elifelet', elifelet)): f().save(os.path.join(out, n+'.glb'), n, small_normals=True)
