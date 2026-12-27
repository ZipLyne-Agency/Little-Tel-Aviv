# Little Tel Aviv

תל אביב הקטנה. A Hebrew and English 3D map of Tel Aviv buses, the Red Line and Israel Railways, with optional street data.

## License

Little Tel Aviv’s original source code is available under the [MIT License](LICENSE).
This license excludes datasets, live feeds, 3D models, images, logos and fonts.
Third-party code and content retain their own licenses. See [Attribution](ATTRIBUTION.md) for sources and terms.

## Run

    npm install
    npm run build
    npm start          # http://127.0.0.1:8787

For development run `npm run api` and `npm run dev` together and open http://localhost:5187.
`npm test` runs the focused tests. `npm run data` downloads the sources into `~/Library/Caches/tlv-live` and rebuilds `public/data` (needs `uv`). Restart the server after that: it reads the routes when it starts.

## Hosting

`npm run deploy` builds and publishes to Cloudflare (`wrangler.jsonc`), on its own, apart from the ZipLyne website. To try that version here first: `npx wrangler dev`.

- Pages, map data and models are static files, which Cloudflare serves free. `public/_headers` sets how long browsers keep them and gives the binary files a type Cloudflare compresses.
- `cloudflare/worker.ts` answers `/api/live`. One shared `LiveFeed` object runs the same `Feed` as the local server, so the source gets about one request a minute however many people watch. Each Cloudflare location keeps the answer for five seconds, and an address may ask 120 times a minute.
- The object starts with the first visitor and is gone a minute or two after the last one.
- To take the site down: `npx wrangler delete`.

## How it works

- `scripts/bake.sh` turns the downloads into `public/data`, in order. One street network (`scripts/net.py`, from OpenStreetMap) drives everything that has to line up: street surfaces, curbs, bridges, cuttings, the tunnel, lane paint, parked cars, bus stops, and the lane or track each vehicle follows (`scripts/paths.py`).
- `scripts/check_streets.py` proves it: it places a bus every few metres along every route and reports how much of it stands inside its own street at its own level, and how far trains are from the mapped rails. Run it after any change to the network.
- `server/` reads one ministry snapshot a minute, as soon as it is published, while someone is watching, places every vehicle on its route line, and serves the last few reports at `/api/live`. It sleeps when nobody is watching.
- `src/live.ts` uses the current server clock. `src/prediction.ts` estimates motion from recent reports along the mapped route, blending bus and tram speeds with the timetable and measured line pace. Trains wait at their next station for a report. Motion tapers after 60 seconds and stops at 90. Reports older than 120 seconds are excluded from live boards and removed from the map after 170 seconds. A vehicle's last reported position is marked separately when selected. Only observations feed arrival estimates and service analysis.
- `src/works.ts` draws bridges, cuttings and the tunnel. Close up, the street opens like a window over each underground train, and stays closed under any bus driving across it. From further away the tunnel is a dashed red line.
- `src/city.ts` and `src/dress.ts` draw the buildings: outlines and heights from the city's survey and Overture, floors, windows, balconies and shopfronts by what each building is. `src/height.ts` keeps houses at 85% of their real height and towers a little less. Buildings never change size; a vehicle being followed shows as an outline through whatever hides it.
- `src/quality.ts` holds the drawing levels. Phones and tablets have their own two, `phone` and `phone-low`, which draw straight to the screen without the computer's extra passes. A `Governor` watches the pace: when it falls well below what the screen can show it tries fewer pixels, then the lower level, and goes back if neither helped.
- The page opens in this order: streets and the tunnel, then the vehicles, then buildings, then trees, road paint, stations and parked cars. `src/data.worker.ts` downloads and prepares them away from the picture, and `prepare` in `src/main.ts` readies each new kind of surface before it is first shown, so the picture does not stop.
- `src/shared/pack.ts` reorders the five largest map files so they compress to about half. Vite does it while building and serving; the files in `public/data` stay plain for the Python scripts.
- `scripts/models/` builds the trams, buses, cars, shelters and 21 landmarks as `public/models/*.glb`, in plain Python.

## Using the map

Buses and Trains start on. Select a vehicle to follow it, check its report age, see connections, or ride in the cab or passenger compartment. Tracks for Israel Railways come from OpenStreetMap and timetable stops. The exact track, platform and movement between reports are estimates. A stop shows approaching services, nearby rentals and parking within 400 meters, and scheduled last departures. Friday departures use an approximate local cutoff 18 minutes before sunset. A delay requires an exact origin departure match.

Open Service for trains, estimated bus gaps, busy stops by time of day (November 2026 ticket validations), and weekend shuttle routes. Search for “Shared Taxi 16” to see both published directions. Weekend and shared taxi lines show route geometry only.

Replay shows December 23, 2026 in Jerusalem time. It connects consecutive five-minute observations of the same trip. The 17:50 sample is missing. Live polling pauses and current street overlays, aircraft and weather disappear until Back to Live. Regenerate `public/data/archive.json` against the matching network with `node scripts/archive.ts` (at most 288 requests, cached locally). The older hourly file remains a compatibility fixture.

## Street and weather data

Bikes & Scooters shows bike availability, paths and parking zones. Traffic includes garages, scheduled works, taxi stands, AutoTel parking and observed aircraft. Weather comes from Ben Gurion Airport. Aircraft expire after 45 seconds and weather after 90 minutes. The local server and Cloudflare share request limits and parsers. Street refresh reservations survive restarts in SQLite.

For local testing with rental availability, traffic speeds and incidents, run the following after building.

    HOST=127.0.0.1 MOBILITY_LIME=1 MOBILITY_BIRD=1 MOBILITY_DOTT=1 MOBILITY_WAZE=1 npm start

These four sources are disabled on public hosts and in the Worker pending permission to display their data. Rentals appear where reported available. Dott links to the vehicle on supported phones when both platform links match. Other rentals link to the operator. The feeds do not track riders.

The service calendar covers the dates in the imported Ministry feed. Refresh the timetable and route data together when those dates expire. The replay is a fixed historical recording, so retain its matching route IDs and geometry when updating the network.

Useful address options: `?lang=en`, `?at=20:30` for another hour's light, `?q=low|medium|high|phone|phone-low` for a fixed quality level, `?debug` for a console handle.
