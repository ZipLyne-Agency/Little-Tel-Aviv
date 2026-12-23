#!/bin/bash
# Downloads every map input into the cache. Safe to re-run: files already there are kept.
set -euo pipefail
C="$HOME/Library/Caches/tlv-live"; mkdir -p "$C"/{gis,gtfs,overture,osm}
BBOX=34.700,31.985,34.915,32.135
[ -s "$C/gtfs/israel-public-transportation.zip" ] || curl -fL -o "$C/gtfs/israel-public-transportation.zip" https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip
B=https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/513/query
gis() { f="$C/gis/b$1.geojson"; [ -s "$f" ] && return
  curl -fsS -m 120 --retry 3 -o "$f.part" "$B?where=1%3D1&outFields=oid_mivne,ms_komot,gova_simplex_2019&outSR=4326&geometryPrecision=6&orderByFields=oid_mivne&resultOffset=$1&resultRecordCount=1000&f=geojson"
  mv "$f.part" "$f"; }
over() { f="$C/overture/$1.parquet"; [ -s "$f" ] && return
  uvx overturemaps download --bbox=$BBOX -f geoparquet --type=$1 -o "$f.part"; mv "$f.part" "$f"; }
# Tree crowns, surveyed from the air in 2024. The server drops long answers now and then.
canopy() { f="$C/gis/t$1.geojson"; [ -s "$f" ] && return
  curl -fsS -m 120 --retry 6 --retry-all-errors -o "$f.part" "${B/513/574}?where=1%3D1&outFields=OBJECTID,Shape_Area&outSR=4326&geometryPrecision=6&maxAllowableOffset=0.000008&orderByFields=OBJECTID&resultOffset=$1&resultRecordCount=2000&f=geojson"
  mv "$f.part" "$f"; }
# Streets, lanes, bridges and rails: OpenStreetMap as Geofabrik cut it on the evening of 22 December 2026. For a newer map,
# change the date and the checksum together, then read what scripts/check_streets.py says.
OSM="$C/osm/israel.osm.pbf"; DAY=261222; SUM=f763cab0d74a1d538be42fbb0b4b65081172be471ce476d21df0b9c3222b75a7
[ -s "$OSM" ] || curl -fL --retry 3 -o "$OSM" "https://download.geofabrik.de/asia/israel-and-palestine/israel-and-palestine-$DAY.osm.pbf"
echo "$SUM  $OSM" | shasum -a 256 -c -
# The city's own list of bus lanes.
[ -s "$C/gis/nataz.json" ] || curl -fsS -m 120 --retry 6 --retry-all-errors -o "$C/gis/nataz.json" "${B/513/611}?where=1%3D1&outFields=*&outSR=4326&f=geojson"
export -f gis over canopy; export C B BBOX
# Four at a time: quick, and still polite to a city server.
seq 0 1000 46000 | xargs -P4 -I{} bash -c 'set -e; gis {}' &
printf '%s\n' building segment water land land_use division | xargs -P6 -I{} bash -c 'set -e; over {}' &
wait %1; wait %2
seq 0 2000 158000 | xargs -P3 -I{} bash -c 'set -e; canopy {}'
ls -l "$C"/overture; ls "$C/gis" | wc -l
