#!/usr/bin/env bash
# Turns the cached downloads into public/data, in the order each step needs the one before.
set -euo pipefail
cd "$(dirname "$0")/.."; mkdir -p public/data
C="$HOME/Library/Caches/tlv-live"
run() { uv run -q --python 3.13 --with pyarrow==27.0.0,shapely==2.2.0,numpy==2.5.5,scipy==1.18.1,mapbox_earcut==2.1.0,osmium==4.4.0,pyvalhalla==3.9.3,rasterio==1.5.2 "$@"; }
[ -s "$C/osm/net.pkl" ] || { run python scripts/extract_osm.py; run bash scripts/graph.sh; }
[ -s "$C/gis/crowns.npy" ] || run python scripts/canopy.py    # trees outside Tel Aviv, read over the network
run python scripts/bake_city.py buildings   # building outlines
run python scripts/lots.py                  # car parks, building sites, pitches, squares
run python scripts/bake_transit.py          # the lane or track every bus and train follows
run python scripts/bake_transit.py          # again, now that it knows which one-way streets carry buses both ways
run python scripts/lanes.py                 # where a bus has room to pass another
run python scripts/bake_streets.py          # streets, bridges, cuttings, the tunnel, stations, lane paint
run python scripts/kerb.py                  # the kerb each bus stop stands at
(cd scripts/models && run python station_plan.py && run python landmarks.py central-bus-station shalom-meir)   # the two buildings streets run through
run python scripts/parked.py                # parked cars
run python scripts/bake_city.py             # ground, trees, names
run python scripts/bake_rail.py             # append heavy rail after building the street network
run python scripts/service-calendar.py     # departures for the final set of routes
run python scripts/sherut.py               # shared taxi route shapes for search
node scripts/context.ts                    # bike paths, weekend lines, parking and station use
run python scripts/check_streets.py         # is every bus inside its own street, and every train on its rails?
