"""Build a compact service calendar for the baked map from the cached ministry GTFS."""
import csv
import datetime as dt
import io
import json
import math
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile
from zoneinfo import ZoneInfo

DATA = Path(__file__).resolve().parents[1] / "public/data"
CACHE = Path.home() / "Library/Caches/tlv-live/gtfs/israel-public-transportation.zip"


def rows(feed, name):
    with feed.open(name + ".txt") as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline=""))


def seconds(time):
    h, m, s = map(int, time.split(":"))
    return h * 3600 + m * 60 + s


def friday_limit(day):
    """Estimated Tel Aviv sunset minus 18 minutes, a planning cutoff, not a religious calendar."""
    if day.weekday() != 4:
        return None
    g = 2 * math.pi * (day.timetuple().tm_yday - 1) / 365
    c, s = math.cos, math.sin
    equation = 229.18 * (0.000075 + 0.001868*c(g) - 0.032077*s(g)
                         - 0.014615*c(2*g) - 0.040849*s(2*g))
    dec = (0.006918 - 0.399912*c(g) + 0.070257*s(g) - 0.006758*c(2*g)
           + 0.000907*s(2*g) - 0.002697*c(3*g) + 0.00148*s(3*g))
    lat = math.radians(32.07)
    angle = math.acos((c(math.radians(90.833)) - s(lat)*s(dec)) / (c(lat)*c(dec)))
    offset = dt.datetime.combine(day, dt.time(12), ZoneInfo("Asia/Jerusalem")).utcoffset()
    return int((720 - 4*(34.79 - math.degrees(angle)) - equation - 18)*60 + offset.total_seconds())


def calendar(feed):
    records = list(rows(feed, "calendar")) if "calendar.txt" in feed.namelist() else []
    changes = list(rows(feed, "calendar_dates")) if "calendar_dates.txt" in feed.namelist() else []
    exceptions = [r["date"] for r in changes]
    first = dt.date.fromisoformat(min([r["start_date"] for r in records] + exceptions))
    end = dt.date.fromisoformat(max([r["end_date"] for r in records] + exceptions))
    count = (end - first).days + 1
    if count > 366:
        raise ValueError("Expected at most a year of services")
    dates = [first + dt.timedelta(days=i) for i in range(count)]
    weekdays = "monday tuesday wednesday thursday friday saturday sunday".split()
    days = [(d.strftime("%Y%m%d"), weekdays[d.weekday()]) for d in dates]
    masks = {r["service_id"]: sum(1 << i for i, (date, name) in enumerate(days)
             if r["start_date"] <= date <= r["end_date"] and r[name] == "1") for r in records}
    for row in changes:
        service = row["service_id"]
        bit = 1 << (dt.date.fromisoformat(row["date"]) - first).days
        active = masks.get(service, 0)
        masks[service] = active | bit if row["exception_type"] == "1" else active & ~bit
    return dates, masks


def words(mask):
    if mask < 1 << 32:
        return mask
    return [(mask >> i) & 0xffffffff for i in range(0, mask.bit_length(), 32)]


def bake(feed):
    dates, masks = calendar(feed)
    routes = {str(r[0]): set(r[8][::3]) for r in json.loads((DATA / "routes.json").read_text())}
    codes = defaultdict(list)
    for i, (code, _, _, x, z, *_) in enumerate(json.loads((DATA / "stops.json").read_text())):
        codes[code].append((i, x, z))
    # Opposite platforms often share both a code and coordinates. Resolve within each route.
    stops = defaultdict(list)
    for row in rows(feed, "stops"):
        x = (float(row["stop_lon"]) - 34.79) * 111320 * math.cos(math.radians(32.07))
        z = (32.07 - float(row["stop_lat"])) * 110900
        for i, sx, sz in codes.get(row["stop_code"], ()):
            if math.hypot(x-sx, z-sz) < 1:
                stops[row["stop_id"]].append(i)
    trips = {r["trip_id"]: (r["route_id"], masks[r["service_id"]])
             for r in rows(feed, "trips") if r["route_id"] in routes}
    # Reuse identical stop offsets across journeys and day masks across departures.
    patterns = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    with feed.open("stop_times.txt") as raw:
        reader = csv.reader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline=""))
        if next(reader)[:7] != ["trip_id", "arrival_time", "departure_time", "stop_id",
                                "stop_sequence", "pickup_type", "drop_off_type"]:
            raise ValueError("Unexpected stop_times columns")
        current = None
        seen = set()
        calls = []

        def flush():
            if not calls:
                return
            route, mask = trips[current]
            pattern = []
            for _, stop, arrival, departure, flags in sorted(calls):
                pattern.extend((stop, arrival-origin, departure-origin, flags))
            patterns[route][tuple(pattern)][origin] |= mask

        for trip, arrival, departure, sid, sequence, pickup, drop, *_ in reader:
            if trip not in trips:
                continue
            if trip != current:
                flush()
                if trip in seen:
                    raise ValueError(f"Noncontiguous trip {trip}")
                seen.add(trip)
                current = trip
                route = trips[trip][0]
                calls = []
                first = int(sequence)
                origin = seconds(departure)
            elif int(sequence) < first:
                first = int(sequence)
                origin = seconds(departure)
            for stop in stops.get(sid, ()):
                if stop not in routes[route]:
                    continue
                # Only ordinary pickup/dropoff. Conditional service needs confirmation.
                flags = int(pickup in ("", "0")) | (int(drop in ("", "0")) << 1)
                calls.append((int(sequence), stop, seconds(arrival), seconds(departure), flags))
                break
        flush()
    grouped = {r: [[calls, [v for start, mask in sorted(times.items()) for v in (start, words(mask))]]
                   for calls, times in groups.items()] for r, groups in patterns.items()}
    print(len(grouped), "of", len(routes), "routes,", dates[0], "through", dates[-1])
    return dict(first=dates[0].isoformat(), cutoff=list(map(friday_limit, dates)), routes=grouped)


if __name__ == "__main__":
    with ZipFile(CACHE) as archive:
        result = bake(archive)
    (DATA / "service-calendar.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")
