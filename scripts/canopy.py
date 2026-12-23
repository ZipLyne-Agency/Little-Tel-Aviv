"""Trees outside Tel Aviv-Yafo, whose own survey stops at the city line: crowns read from the open one-metre canopy height map
by Meta and the World Resources Institute (version 2). Writes gis/crowns.npy as x, z, crown radius in local metres."""
import math, os
import numpy as np, rasterio
from rasterio.windows import from_bounds
from scipy import ndimage as nd
from net import C, E, LAT0, LON0, KX, KZ, N, S, W
R = 6378137
mx, my = (lambda lon: math.radians(lon)*R), (lambda lat: math.log(math.tan(math.pi/4+math.radians(lat)/2))*R)
def quadkey(lon, lat, z=10):
    x = int((lon+180)/360*2**z); y = int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*2**z)
    return ''.join(str(((x >> i) & 1)+2*((y >> i) & 1)) for i in range(z-1, -1, -1))
out = []
for q in sorted({quadkey(a, b) for a in (W, E) for b in (S, N)}):
    with rasterio.open(f'/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/{q}.tif') as f:
        b = f.bounds; box = (max(mx(W), b.left), max(my(S), b.bottom), min(mx(E), b.right), min(my(N), b.top))
        if box[0] >= box[2] or box[1] >= box[3]: continue
        w = from_bounds(*box, f.transform); a = f.read(1, window=w).astype('f4'); t = f.window_transform(w); print(q, f.res, f.dtypes, a.shape, 'tallest', a.max())
    a[~np.isfinite(a) | (a > 60)] = 0
    m = t.a*math.cos(math.radians(LAT0))      # metres on the ground per pixel
    s = nd.gaussian_filter(a, .9/m); top = (s == nd.maximum_filter(s, size=max(3, int(round(5.6/m)) | 1))) & (a >= 2.6)
    j, i = np.nonzero(top); lab, _ = nd.label(top); keep = np.unique(lab[top], return_index=True)[1]; j, i = j[keep], i[keep]
    area = nd.uniform_filter((a >= 2).astype('f4'), size=int(round(9/m)) | 1)[j, i]; h = a[j, i]
    r = np.clip(.8+.26*h, 1.2, 4.6)*np.clip(.55+area, .6, 1.1)
    X, Y = t.c+(i+.5)*t.a, t.f+(j+.5)*t.e; lon = np.degrees(X/R); lat = np.degrees(2*np.arctan(np.exp(Y/R))-math.pi/2)
    out.append(np.column_stack(((lon-LON0)*KX, -(lat-LAT0)*KZ, r)))
P = np.vstack(out); np.save(C+'gis/crowns.npy', P.astype('f4')); print('crowns', len(P))
