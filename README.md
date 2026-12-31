# CIMUMW60 — Civic Intelligence Mumbai Ward 60

**v0.4.1 · evaluation candidate.** Local-first civic reporting and review using
plain JSON, CSV, ordinary image files, Leaflet and Three.js. The public
repository and GitHub Pages are for code and synthetic examples only.
Private image processing lives in [CIMUMW60-MLOps](https://github.com/nishanthkottapalli/CIMUMW60-MLOps).

## Local development

Node.js 22, Python 3 and a modern browser with OPFS, Web Locks and Web Crypto
are required.

```sh
npm install --ignore-scripts
npm test
npm run build
npm start
```

Open http://localhost:8080. Start in synthetic evaluation mode. Select **Workspace
→ Private field records** only on your own local origin. A public Pages build
disables field mode. Private data is not encrypted by the application itself.

For browser regression tests:
```sh
npx playwright install --with-deps chromium
npm run browser
```

## Read the code in this order

| File | What it owns |
| --- | --- |
| `index.html`, `styles/main.css` | Page layout, dialogs and responsive controls |
| `src/domain.mjs` | Stable import facade for the four independent domain modules |
| `src/taxonomy.mjs` | The 21 category definitions, fields and duplicate thresholds |
| `src/validation.mjs` | Location, timestamp, evidence and processing-result validation |
| `src/lifecycle.mjs` | Deterministic event replay and human-reviewed state transitions |
| `src/analytics.mjs` | Haversine matching, 50 m cells, CSV and GeoJSON |
| `src/files.mjs` | OPFS JSON snapshots, locks, image checksums and backup/restore |
| `src/geography.mjs` | WGS84 coordinates, OSM reconstruction, point-in-polygon, local metre projection |
| `src/maps.mjs` | Leaflet and Three.js renderers |
| `src/privacy.mjs` | Crop/mask, flattened PNG and minimised request |
| `src/app.mjs` | Browser event handling and composition of the above modules |
| `src/fixtures.mjs` | 63 synthetic observations (not actual civic conditions) |

See [development guide](docs/DEVELOPMENT.md) for the end-to-end workflow,
invariants and maintenance conventions.

## Geographic data

The 2025 electoral boundary is an approximate PDF-derived community dataset.
Check reuse permissions before retrieving it. OSM data is subject to ODbL.
No actual boundary or OSM data is bundled or published automatically.

```sh
node scripts/prepare-geography.mjs --accept-boundary-terms
```

Import the generated local boundary and OSM files through Workspace. Check
geographic alignment against authoritative ward information in person.

## Privacy and HITL

Original media, exact coordinates, notes and events remain local. Only the
reviewed, flattened PNG crop, random package identifier, category and hash
enter the private processing request. Do not commit field evidence to either
public source or Pages. Five person-conduct categories are text-only.
Computer vision suggestions require human review. No automatic issue closure,
identification, accusation or authority submission.

## Pages

The CI workflow builds an explicit file allowlist and verifies that data is
generated from synthetic fixtures. Set Settings → Pages → Source to GitHub
Actions. Deployment must follow successful tests. Never publish the local
workspace or use the public URL to collect real field evidence.

```sh
npm run build:pages
node scripts/verify-pages.mjs
```

## Qualification status

The code and CI configuration are implementation candidates. Browser,
actual geography and field tests still require observed passing results.
Do not infer success from workflow configuration or synthetic statistics.

## v0.4.1 evidence workflow

Use the public real-geography viewer or the separate synthetic demo. The local
private field workspace requires loaded Ward 60 geography. Synthetic local
reports accept only generated demo images; real photographs belong in field
mode. The real public ward view does not contain simulated case markers.

1. Create a private observation and select a local image.
2. Open its privacy editor, crop and mask, inspect exact flattened PNG pixels.
3. Approve the derivative; export individual requests or the pending batch.
4. Process using the private MLOps local exchange CLI.
5. Import the result or result-batch JSON into the durable review queue.
6. Review each suggestion; no decision automatically changes the civic state.
7. Optionally label separately approved pothole derivatives for training.

The public build now attempts raw OSM, a verified previous snapshot, bounded
OpenFreeMap display vectors and a Geofabrik extract. A boundary-only build is
explicitly labelled degraded. Run the preparation script with --require-vectors
for strict qualification. The electoral boundary is fetched from its pinned
publisher rather than redistributed without a confirmed licence.
