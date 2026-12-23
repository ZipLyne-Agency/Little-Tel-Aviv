#!/usr/bin/env bash
# Builds the street graph the bus routes are matched to, from the cut-out map.
set -euo pipefail
C="$HOME/Library/Caches/tlv-live/osm"; mkdir -p "$C/tiles"
python - "$C" <<'P'
import json, sys, valhalla
c = json.loads(json.dumps(valhalla.get_config(tile_extract='', tile_dir=sys.argv[1]+'/tiles')))
for k in ('tile_extract', 'admin', 'timezone', 'landmarks', 'traffic_extract'): c['mjolnir'].pop(k, None)
c['service_limits']['trace'].update(max_shape=60000, max_distance=400000.0); json.dump(c, open(sys.argv[1]+'/valhalla.json', 'w'))
P
"$(python -c 'import valhalla; print(valhalla.PYVALHALLA_DIR)')/bin/valhalla_build_tiles" -c "$C/valhalla.json" "$C/area.osm.pbf" 2>&1 | grep -iE 'error|critical' || true
