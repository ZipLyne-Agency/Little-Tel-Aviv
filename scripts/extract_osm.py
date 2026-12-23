"""Cuts the streets, rails, platforms and crossings of the map area out of the OpenStreetMap file for Israel.
Writes osm/net.pkl (ways with their nodes, light-rail relations) and osm/area.osm.pbf (for the route matcher).
Run by scripts/bake.sh."""
import os, pickle, osmium
C = os.path.expanduser('~/Library/Caches/tlv-live/osm/')
W, S, E, N = 34.690, 31.975, 34.925, 32.145
keep, ways, need, nodes, tags, rels = set(), [], set(), {}, {}, []

class Ways(osmium.SimpleHandler):
    """Every way that touches the area, with its nodes in order."""
    def way(self, w):
        t = w.tags
        if not ('highway' in t or 'railway' in t or t.get('public_transport') == 'platform' or t.get('waterway') in ('river', 'stream', 'canal')): return
        p = [(n.ref, n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(p) < 2 or not any(W < x < E and S < y < N for _, x, y in p): return
        ways.append(dict(id=w.id, tags=dict(t), nodes=[a for a, _, _ in p])); keep.add(w.id)
        for a, x, y in p: nodes[a] = (x, y)
    def relation(self, r):
        t = dict(r.tags)
        if t.get('route') == 'light_rail' or t.get('type') == 'restriction':
            rels.append(dict(id=r.id, tags=t, members=[(m.type, m.ref, m.role) for m in r.members]))

class NodeTags(osmium.SimpleHandler):
    def node(self, n):
        if n.id in nodes and len(n.tags): tags[n.id] = dict(n.tags)

SRC = C+'israel.osm.pbf'
Ways().apply_file(SRC, locations=True)
out = C+'area.osm.pbf'
if os.path.exists(out): os.remove(out)
w = osmium.SimpleWriter(out)
class Copy(osmium.SimpleHandler):
    def node(self, n):
        if n.id in nodes:
            w.add_node(n)
            if len(n.tags): tags[n.id] = dict(n.tags)
    def way(self, x):
        if x.id in keep: w.add_way(x)
    def relation(self, r):
        if r.tags.get('type') == 'restriction' and any(m.type == 'w' and m.ref in keep for m in r.members): w.add_relation(r)
Copy().apply_file(SRC); w.close()
rels = [r for r in rels if any(t == 'w' and i in keep for t, i, _ in r['members'])]
pickle.dump(dict(ways=ways, nodes=nodes, tags=tags, rels=rels), open(C+'net.pkl', 'wb'))
print('ways', len(ways), 'nodes', len(nodes), 'relations', len(rels))
