"""Parked cars: a small hatchback and a tall crossover, plain and unbranded. Each comes with a light version for further away.
x runs nose to tail (nose at +x), y up from the road. TINT faces take each car's own paint."""
import os
from kit import *

DARK, RIM, SILL, WINDOW, UNDER = '191b1f', '9a9ea4', '2a2d31', '2c3a45', (0, 0, 0, .3)

def ring(x0, x1, z, y0, y1, r):
    """Plan ring with clipped corners; its height runs from y0 at the tail to y1 at the nose."""
    p = [(x1-r, z), (x0+r, z), (x0, z-r), (x0, -z+r), (x0+r, -z), (x1-r, -z), (x1, -z+r), (x1, z-r)]
    return [(x, mix(y0, y1, (x-x0)/(x1-x0)), k) for x, k in p]

def car(L, W, belt, nose, roof, screen, back, far=False):
    """belt and nose: height of the body at the tail and at the front. screen: where the windscreen meets the hood. back: how far the tail window leans."""
    m = Mesh(); a, z = L/2, W/2
    m.quad((-a+.1, .02, z-.04), (a-.1, .02, z-.04), (a-.1, .02, -z+.04), (-a+.1, .02, -z+.04), UNDER)
    cabin = ring(-a+.12, screen, z-.07, belt, belt-.02, .1); top = ring(-a+.12+back, screen-.92, z-.24, roof-.03, roof-.05, .1)
    if far:
        body = [ring(-a, a, z, .22, .22, .16), ring(-a+.03, a-.05, z-.03, belt, nose, .18)]
        m.loop(body, ['ffffff'], [TINT]); m.poly(body[1][::-1], 'ffffff', TINT); m.loop([cabin, top], ['6b7883'], [FIXED]); m.poly(top[::-1], 'ffffff', TINT)
        return m
    body = [ring(-a+.06, a-.06, z-.07, .2, .2, .2), ring(-a, a, z-.01, .34, .34, .2), ring(-a, a, z, .55, .52, .2), ring(-a+.03, a-.05, z-.03, belt-.07, nose-.07, .22), ring(-a+.1, a-.16, z-.1, belt, nose, .22)]
    m.loop(body, [SILL, 'ffffff', 'ffffff', 'ffffff'], [FIXED, TINT, TINT, TINT]); m.poly(body[4][::-1], 'ffffff', TINT)
    m.loop([cabin, top], [WINDOW], [FIXED]); crown = [(x*.97-.01, y+.05, k*.93) for x, y, k in top]; m.loop([top, crown], ['ffffff'], [TINT]); m.poly(crown[::-1], 'ffffff', TINT)
    # Roof posts at the corners and between the doors.
    for s in (1, -1):
        for i, j, w in ((0, 0, .09), (1, 1, .16)):
            p, q = cabin[i], top[j]; e = .012*s; d = -w if i == 0 else w
            m.facing([(p[0], p[1], s*p[2]+e), (p[0]+d, p[1], s*p[2]+e), (q[0]+d, q[1], s*q[2]+e), (q[0], q[1], s*q[2]+e)], (0, 0, s), 'ffffff', TINT)
        xb = (screen-a)/2-.2; m.facing([(xb-.05, belt, s*(z-.055)), (xb+.05, belt, s*(z-.055)), (xb+.05, roof-.04, s*(z-.225)), (xb-.05, roof-.04, s*(z-.225))], (0, .2, s), DARK)
        for x in (a-.82, -a+.76):
            m.tube((x, .33, s*(z-.2)), (x, .33, s*(z+.012)), .33, DARK, n=12, caps=(False, True)); m.disc((x, .33, s*(z+.018)), .2, 'z' if s > 0 else '-z', RIM, n=8)
        m.box(screen-.42, screen-.28, belt-.02, belt+.12, s*(z-.04) if s > 0 else -z-.13, z+.13 if s > 0 else s*(z-.04), 'ffffff', TINT)
        m.facing([(a-.035, .56, s*(z-.52)), (a-.035, nose-.09, s*(z-.52)), (a-.1, nose-.09, s*(z-.24)), (a-.03, .56, s*(z-.22))], (1, 0, 0), 'e9eef2', HEAD)
        m.facing([(-a-.012, .6, s*(z-.42)), (-a+.0, belt-.09, s*(z-.42)), (-a+.0, belt-.09, s*(z-.22)), (-a-.012, .6, s*(z-.22))], (-1, 0, 0), '9c1420', TAIL)
    m.facing([(a+.006, .36, -.5), (a+.006, .5, -.5), (a+.006, .5, .5), (a+.006, .36, .5)], (1, 0, 0), DARK)
    for x, n in ((a+.012, 1), (-a-.012, -1)): m.facing([(x, .4, -.26), (x, .51, -.26), (x, .51, .26), (x, .4, .26)], (n, 0, 0), 'e8c23a')
    return m

SHAPES = dict(hatch=(4.05, 1.74, .92, .78, 1.47, .98, .42), tall=(4.5, 1.84, 1.03, .92, 1.66, 1.06, .34))
if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models')
    for k, s in SHAPES.items(): car(*s).save(f'{out}/car-{k}.glb', f'car-{k}', True); car(*s, far=True).save(f'{out}/car-{k}-far.glb', f'car-{k}-far', True)
