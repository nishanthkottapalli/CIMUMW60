# Developer guide

## A report from input to output

```mermaid
flowchart LR
    UI[index.html + app.mjs] --> Domain[domain.mjs]
    Domain --> Replay[validation.mjs and lifecycle.mjs]
    Replay --> Files[files.mjs: single workspace.json]
    Files --> Maps[maps.mjs: 2D and 3D]
    Files --> Analytics[analytics.mjs: CSV / GeoJSON / analytics]
    UI --> Privacy[privacy.mjs: crop + mask + confirm]
    Privacy --> Request[Minimised request JSON]
    Request --> MLOps[Private MLOps batch]
    MLOps --> Result[Result JSON]
    Result --> Review[Human evidence review event]
    Review --> Domain
```

- The event stream is the source of truth. Current records are derived, never
  separately edited. A successful change writes a whole JSON snapshot.
- The map stores longitude before latitude. Local coordinates use metres,
  with x east and z south. Projection is a local approximation.
- One workspace lock protects writes by cooperating tabs. Evidence files are
  written before the snapshot references their hashes. Interrupted writes may
  leave unreferenced evidence; they do not create partial logical records.
- A fresh absent observation is required for resolution and verification;
  a fresh present observation is required for reopening.
- Privacy approval binds the original's local reference and the flattened
  derivative digest. ML output must match the approved package.
- A model score is not a legal finding, a calibrated probability or proof
  of physical severity.

## Readable source conventions

Four spaces, meaningful names, one statement per line, 100-character target,
no minified application source. Keep third-party vendor bundles separate.
Write short comments explaining invariants, units, coordinate conventions and
the reason for non-obvious decisions, rather than restating each operation.
New algorithms belong in domain or geography modules, not DOM handlers.

Prettier is an optional development tool:
```sh
npx --yes prettier@3.6.2 --write src scripts tests styles index.html service-worker.js
```
Review formatting changes before committing; avoid changing logic and formatting
in the same diff where possible.

## Test strategy

1. Unit checks: event replay, GIS, duplicate suggestions, checksums, contracts.
2. Browser checks: actual Leaflet and WebGL, OPFS reload, offline shell and mobile.
3. Publication check: generated fixture data and exact build allowlist.
4. Private field acceptance: GPS, camera, redaction and backup on target devices.
5. Model acceptance: independently labelled positive and negative examples and
   explicit human approval. Never replace real tests with synthetic demonstrations.

CI may fail before source execution; check the failed step and job log before
claiming a code defect or a passing release.
