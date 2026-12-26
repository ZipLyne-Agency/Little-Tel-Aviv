"""Extract shared taxi 16 from the Ministry timetable. No vehicle positions are inferred."""
import csv
import io
import json
from pathlib import Path
from zipfile import ZipFile


def rows(archive, name):
    with archive.open(name + ".txt") as file:
        yield from csv.DictReader(io.TextIOWrapper(file, encoding="utf-8-sig", newline=""))


source = Path.home() / "Library/Caches/tlv-live/gtfs/israel-public-transportation.zip"
with ZipFile(source) as archive:
    routes = {r["route_id"] for r in rows(archive, "routes")
              if r["route_type"] == "8" and r["agency_id"] == "97" and r["route_short_name"] == "16"}
    paths = {r["shape_id"]: [] for r in rows(archive, "trips") if r["route_id"] in routes}
    with archive.open("shapes.txt") as file:
        records = csv.reader(io.TextIOWrapper(file, encoding="utf-8-sig", newline=""))
        columns = next(records)
        key, x, y, order = map(columns.index, ("shape_id", "shape_pt_lon", "shape_pt_lat", "shape_pt_sequence"))
        for row in records:
            if row[key] in paths:
                lon, lat = float(row[x]), float(row[y])
                if not (34.70 < lon < 34.915 and 31.985 < lat < 32.135):
                    raise ValueError("Shared taxi route left the map")
                paths[row[key]].append((int(row[order]), lon, lat))
if len(paths) != 2 or any(len(points) < 2 for points in paths.values()):
    raise ValueError("Check the shared taxi routes before refreshing the map")
lines = [[[lon, lat] for _, lon, lat in sorted(points)] for points in paths.values()]
target = Path(__file__).resolve().parents[1] / "src/shared/sherut.json"
target.write_text(json.dumps(lines, separators=(",", ":"), allow_nan=False) + "\n")
print("Shared taxi 16, points per direction", [len(line) for line in lines])
