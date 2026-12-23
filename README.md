# Little Tel Aviv

תל אביב הקטנה. A live 3D map of the Tel Aviv Red Line and the buses around it, in Hebrew and English, at https://littletlv.ziplyne.agency.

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
- `src/live.ts` plays vehicles 130 seconds behind the clock, so they move between two real reports, and keeps them from standing inside one another. Arrival times start from the last real report and add the timetable's running time at the pace that line is really moving. They are labelled as estimates.
- `src/works.ts` draws bridges, cuttings and the tunnel. Close up, the street opens like a window over each underground train, and stays closed under any bus driving across it. From further away the tunnel is a dashed red line.
- `src/city.ts` and `src/dress.ts` draw the buildings: outlines and heights from the city's survey and Overture, floors, windows, balconies and shopfronts by what each building is. `src/height.ts` keeps houses at 85% of their real height and towers a little less. Buildings never change size; a vehicle being followed shows as an outline through whatever hides it.
- `scripts/models/` builds the trams, buses, cars, shelters and 21 landmarks as `public/models/*.glb`, in plain Python.

What is invented: parked cars, roof objects, wall colors, window and balcony patterns, shopfronts, and the exact look of shelters. What is real: outlines, heights, streets, crossings, tracks, stations, stops, trees inside Tel Aviv, and every vehicle.

Useful address options: `?lang=en`, `?at=20:30` for another hour's light, `?q=low|medium|high` for a fixed quality level, `?debug` for a console handle.
