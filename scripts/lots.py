"""Open ground that is neither street nor park: car parks and bus terminals, building sites, sports pitches, squares.
Reads the OpenStreetMap file for Israel, writes osm/lots.pkl in local metres. Run by scripts/bake.sh after the building outlines."""
import collections, os, pickle, osmium
import numpy as np, shapely
from shapely import STRtree
from bake_city import C, FRAME, proj, polys
got = collections.defaultdict(list); aisles = []
TURF = ('soccer', 'football', 'american_football', 'rugby', 'baseball', 'field_hockey')

class Areas(osmium.SimpleHandler):
    def area(self, a):
        t = a.tags; am, lu, kind = t.get('amenity'), t.get('landuse'), None
        if am == 'parking' and t.get('parking') in (None, 'surface') and t.get('covered') != 'yes' and t.get('building') is None: kind = 'lot'
        elif am in ('bus_station', 'fuel'): kind = 'terminal' if am == 'bus_station' else 'lot'
        elif lu in ('construction', 'brownfield'): kind = 'site'
        elif t.get('leisure') == 'pitch' and t.get('covered') != 'yes' and t.get('indoor') != 'yes': kind = 'turf' if any(s in TURF for s in (t.get('sport') or '').split(';')) else 'court'
        elif t.get('place') == 'square' or (t.get('highway') == 'pedestrian' and t.get('area') == 'yes'): kind = 'paving'
        if not kind: return
        for o in a.outer_rings():
            p = [(n.lon, n.lat) for n in o if n.location.valid()]
            if len(p) < 4 or not (34.70 < p[0][0] < 34.915 and 31.985 < p[0][1] < 32.135): continue
            holes = [h for h in ([(n.lon, n.lat) for n in r if n.location.valid()] for r in a.inner_rings(o)) if len(h) > 3]; got[kind].append((shapely.Polygon(p, holes), t.get('sport') or ''))
    def way(self, w):
        if w.tags.get('service') == 'parking_aisle' and w.tags.get('covered') != 'yes':
            p = [(n.lon, n.lat) for n in w.nodes if n.location.valid()]
            if len(p) > 1 and 34.70 < p[0][0] < 34.915 and 31.985 < p[0][1] < 32.135: aisles.append(shapely.LineString(p))

if __name__ == '__main__':
    Areas().apply_file(C+'osm/israel.osm.pbf', locations=True)
    out = {}
    for k, v in got.items():
        g = shapely.make_valid(proj(np.array([p for p, _ in v]))); out[k] = [(q, s) for x, (_, s) in zip(g, v) for q in polys(x) if q.area > 40 and FRAME.intersects(q)]
    out['aisles'] = list(proj(np.array(aisles))); pickle.dump(out, open(C+'osm/lots.pkl', 'wb'))
    print({k: (len(v), round(sum(q.area for q, _ in v)/1e4)) if k != 'aisles' else len(v) for k, v in out.items()}, 'count, hectares')
