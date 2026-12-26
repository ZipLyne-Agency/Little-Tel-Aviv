"""Append Israel Railways to a baked map, or refresh only the rail suffix.

The Ministry supplies train numbers and timed stops but no shapes. Follow the
same OSM track nodes and elevations as bake_streets, including the Ayalon cut.
"""
import collections
import csv
import heapq
import io
import json
import math
from pathlib import Path
import zipfile

import numpy as np
import shapely
from net import C, FRAME, local, net

DATA = Path(__file__).resolve().parents[1] / 'public/data'

# OSM nodes just beyond the frame, in arrival/departure order. The eastern
# Sharon loop enters from Rosh HaAyin, not from Herzliya on the coastal line.
NORTH = (3302835777, 5439093923)
EAST = (1116471493, 2214689874)
BAT_YAM = (8814693334, 2198186411)
LOD = (12468927352, 2977995230)
AIRPORT = (1109639007, 9130634561)


def tracks(ways):
    graph = collections.defaultdict(list)
    coordinates = {}
    for w in ways:
        if w.kind != 'rail' or w.tags.get('service') in ('yard', 'spur'): continue
        preferred = w.tags.get('railway:preferred_direction')
        for n, (x, z), y in zip(w.nodes, w.p, w.h):
            coordinates[n] = (x, z, y)
        for a, b, distance in zip(w.nodes, w.nodes[1:], np.diff(w.s)):
            for u, v, against in ((a, b, 'backward'), (b, a, 'forward')):
                weight = 10 if preferred == against else 3 if w.tags.get('service') else 1
                graph[u].append((v, distance * weight, w.tunnel))

    used = set()
    def follow(start, finish):
        pending, cost, before = [(0, start)], {start: 0}, {}
        while pending:
            d, u = heapq.heappop(pending)
            if u == finish: break
            if d > cost[u]: continue
            for v, length, tunnel in graph[u]:
                # A switch can only be taken in the direction of travel.
                if u in before:
                    x, z, _ = coordinates[u]
                    a, b, _ = coordinates[before[u][0]]
                    c, e, _ = coordinates[v]
                    if (x-a)*(c-x) + (z-b)*(e-z) <= 0: continue
                # Prefer a separate main track over running against an earlier path.
                if (v, u) in used: length *= 5
                if d + length >= cost.get(v, math.inf): continue
                cost[v], before[v] = d + length, (u, tunnel)
                heapq.heappush(pending, (d + length, v))
        if finish not in before:
            raise ValueError(f'Disconnected OSM rail corridor {start} to {finish}')
        nodes, covered = [finish], []
        while nodes[-1] != start:
            u, tunnel = before[nodes[-1]]
            used.add((u, nodes[-1]))
            nodes.append(u)
            covered.append(tunnel)
        points = np.array([coordinates[n] for n in reversed(nodes)])
        # Trim the approaches outside the map, leaving room for the last coach.
        mask = shapely.contains_xy(FRAME.buffer(250), *points[:, :2].T)
        i, j = np.flatnonzero(mask)[[0, -1]]
        return points[i:j+1], np.array(covered[::-1])[i:j]
    return follow


def timetable():
    with zipfile.ZipFile(C + 'gtfs/israel-public-transportation.zip') as archive:
        def rows(name):
            return csv.DictReader(io.TextIOWrapper(archive.open(name + '.txt'), encoding='utf-8-sig'))

        routes = {r['route_id'] for r in rows('routes') if r['agency_id'] == '2' and r['route_type'] == '2'}
        trips = {r['trip_id']: r for r in rows('trips') if r['route_id'] in routes}
        stops = {r['stop_id']: r for r in rows('stops')}
        english = {r['trans_id']: r['translation'] for r in rows('translations') if r['lang'] == 'EN'}
        times = collections.defaultdict(list)
        # Stream the nationwide file, parsing only rows for rail trips.
        keys = {k.encode() for k in trips}
        prefixes = tuple({k[:2] for k in keys})
        with archive.open('stop_times.txt') as source:
            assert source.readline().decode('utf-8-sig').startswith('trip_id,arrival_time,departure_time,stop_id,stop_sequence')
            for line in source:
                if not line.startswith(prefixes): continue
                if line.partition(b',')[0] not in keys: continue
                trip, arrival, _, stop, seq, *_ = line.decode().split(',')
                h, m, s = map(int, arrival.split(':'))
                times[trip].append((int(seq), stop, h*3600 + m*60 + s))
    # Several calendars may publish the same service. Keep its commonest pattern.
    patterns = collections.defaultdict(collections.Counter)
    for trip, visits in times.items():
        row = trips[trip]
        origin = min(visits)[2]
        pattern = tuple((stop, t-origin) for _, stop, t in sorted(visits))
        patterns[int(row['route_id'])][row['trip_headsign'], pattern] += 1
    return stops, english, patterns


def bake(ways, directory=DATA):
    stops, english, patterns = timetable()
    xy = {k: local(float(s['stop_lon']), float(s['stop_lat'])) for k, s in stops.items()}
    inside = {k for k, p in xy.items() if FRAME.contains(shapely.Point(p))}
    def name(k):
        he = stops[k]['stop_name'].replace("''", '"')
        return [he, english.get(he, '').strip()]

    # Only replace an earlier append from this script. All bus and tram
    # indices, origins and binary columns remain unchanged.
    routes = json.loads((directory/'routes.json').read_text())
    stations = json.loads((directory/'stops.json').read_text())
    columns = np.fromfile(directory/'lines.bin', '<i2').reshape(3, -1)
    base = [r for r in routes if not r[1] or r[3] != 2]
    assert routes[:len(base)] == base
    if len(base) < len(routes):
        n = max(r[6]+r[7] for r in base)
        first = min(i for r in routes[len(base):] for i in r[8][::3])
        assert all(i < first for r in base for i in r[8][::3])
        stations, columns = stations[:first], columns[:, :n]
    routes = base
    ids = {r[0] for r in routes}
    indices, paths, packed = {}, {}, [columns]
    follow = tracks(ways)
    corridors = {}
    for north, south in [(NORTH, LOD), (NORTH, AIRPORT), (EAST, BAT_YAM)]:
        for a, b in [(north, south), (south, north)]:
            points, covered = follow(a[0], b[1])
            points = np.round(points * 10).astype(int)
            distances = np.r_[0, np.cumsum(np.hypot(*np.diff(points[:, :2], axis=0).T)/10)]
            corridors[a, b] = points, covered, distances, shapely.LineString(points[:, :2]/10)

    for route, choices in sorted(patterns.items()):
        number, calls = choices.most_common(1)[0][0]
        local_calls = [(k, t) for k, t in calls if k in inside]
        if not local_calls: continue
        assert route not in ids and number
        served = {k for k, _ in local_calls}
        # GTFS stop IDs for the Sharon branch, Moshe Dayan and Ben Gurion.
        if served.intersection({'37352', '37294', '37346'}):
            north, south = EAST, BAT_YAM
        else:
            north, south = NORTH, AIRPORT if '37306' in served else LOD
        first, last = local_calls[0][0], local_calls[-1][0]
        toward_south = xy[first][1] < xy[last][1] if first != last else xy[calls[0][0]][1] < xy[calls[-1][0]][1]
        key = (north, south) if toward_south else (south, north)
        points, covered, distances, line = corridors[key]
        positions = []
        for k, t in local_calls:
            point = shapely.Point(xy[k])
            if line.distance(point) > 60: raise ValueError(f'Route {route} misses {k} by {line.distance(point):.1f} m')
            if k not in indices:
                indices[k] = len(stations)
                stations.append([stops[k]['stop_code'], *name(k), *[round(x, 1) for x in xy[k]]])
            positions.append((indices[k], line.project(point), t))
        assert all(a[1] < b[1] for a, b in zip(positions, positions[1:])), route
        # A terminating train must not run on through the next station.
        i = int(distances.searchsorted(positions[0][1]-180)) if first == calls[0][0] else 0
        j = int(distances.searchsorted(positions[-1][1]+100)) if last == calls[-1][0] else len(points)
        if (key, i, j) not in paths:
            q = points[i:j]
            data = np.column_stack((np.diff(q[:, :2], axis=0, prepend=q[:1, :2]), q[:, 2]))
            assert np.abs(data).max() < 32767
            changes = np.flatnonzero(np.diff(np.r_[0, covered[i:j-1], 0]))
            under = np.round(distances[i+changes]-distances[i], 1).reshape(-1, 2).tolist()
            paths[key, i, j] = (sum(p.shape[1] for p in packed), len(q), under)
            packed.append(data.T.astype('<i2'))
        start, count, under = paths[key, i, j]
        visits = [v for index, s, t in positions for v in (index, round(float(s-distances[i]), 1), t)]
        routes.append([route, 1, number, 2, *name(calls[-1][0]), start, count, visits, 0, under, *points[i, :2].tolist(), []])

    assert indices and len(routes) > len(ids)
    np.concatenate(packed, axis=1).tofile(directory/'lines.bin')
    for file, rows in [('routes', routes), ('stops', stations)]:
        (directory/f'{file}.json').write_text(json.dumps(rows, ensure_ascii=False, separators=(',', ':')))
    print(len(routes)-len(ids), 'trains on', len(paths), 'paths serving', len(indices), 'stations')


if __name__ == '__main__':
    bake(net().ways)
