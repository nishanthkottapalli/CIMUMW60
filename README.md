# CIMUMW60 — Civic Intelligence Mumbai Ward 60

v0.5.4. Public browser map, anonymous reporting and reviewed civic board.
CIMUMW60 branding is retained. The private admin application, local evidence
workflows, Google sync and computer vision live in the private
[CIMUMW60-MLOps repository](https://github.com/nishanthkottapalli/CIMUMW60-MLOps).

## Public site

```sh
npm install --ignore-scripts
npm test
npm run build:pages
npm start
```

Pages contains actual OSM map geometry when acquired, but no synthetic
civic records, private report files or admin interface. An empty static
publication is not evidence of an absence of issues.

## Google reporting

```sh
npm run build:google
```

See [Google deployment](google/README.md). Apps Script HTML Service hosts
the anonymous reporting form and reviewed live board. The public Pages
application links to its configured /exec URL via CIMUMW60_GOOGLE_WEBAPP_URL
(GitHub Actions variable, not a secret). Without an authorised deployment,
reporting remains unavailable. No user needs local setup. The Google
account owner must initialise private Drive/Sheets resources and authorise
anonymous access where permitted. This is not a live Google deployment.

The community intake is a pilot. Abuse controls, retention, volunteer access,
actual device testing and deployment qualification are required. No email
or social posting is automatically enabled.

## Administrator migration

The earlier admin source has been moved into CIMUMW60-MLOps/admin. Existing
local OPFS backups must be handled privately. Previous Git history remains
intact; deleting source from this branch does not erase its history. The
legacy Python intake is retired for this pilot.

## Geographic provenance

Ward 60 uses the approximate community-digitised October 2025 electoral
boundary from its pinned publisher. OSM data is ODbL. If boundary loading
fails, the real vector map can still be explored without claiming ward
membership. Building heights are mapped or estimated. No fabricated cases
are published.

## PDF-inspired public experience

Map opens in 3D when the OSM snapshot and WebGL are usable. Leaflet is the
loading and failure fallback; explicit 2D selection stays in effect until
the user chooses 3D. Report, Live board and Map follow the community
presentation design. The reporting page shows the Snap/Pick/Send layout on
desktop (Pick first on mobile so text-only categories cannot accidentally
attach images). The public site links to the Google reporting and publication
views when configured. No sample complaint statistics, exact public pins or
hotspots are invented. The current publication contract has no generalised
hotspot coordinates or independent resolution durations. Those require the
private workflow to publish reviewed values in a future increment.

## Supervised evaluation (no Google dependency)

The public reporting form is available at report.html when the future Google
webapp URL is unset. It produces a minimised report package after explicit
evaluation consent, with optional separate training permission. Download and
transfer privately to the authorised CIMUMW60-MLOps coordinator. A downloaded
package is NOT an online submission or a server receipt. Do not send it via
public links or commit plaintext. The internal evaluation console validates,
encrypts and synchronises the collected records into the private repository.

The public Pages build accepts only publication/current.json, a strict
allowlisted, manually approved snapshot. Copy only an inspected export from
the internal console. No synthetic cases, original photos, exact pins,
tracking secrets or internal notes. Hotspots use 80m grid cells containing
at least three distinct open reviewed cases; this is aggregation, not
physical-asset deduplication. Empty state is explicit. Google remains a
separate future production backend. No online evaluation gateway is deployed.

## v0.5.4 — vector-only map repair

The public map and evaluation pin picker no longer request OSM raster tiles. The reporter draws road lines, building footprints, land-use and water from the verified public snapshot. Point tags do not create image markers. Named-place search is local and GPS remains optional. A missing outline is explicit; supervised export requires verified ward membership. Google reporting source uses the same tile-free pin UI; live Google deployment remains deferred.

## v0.5.5 — report picker and civic pictograms

The evaluation report uses the main application's Three.js renderer by default, with Leaflet fallback when WebGL or vectors are unavailable. The selected coordinate is independent of the renderer. Camera and existing-photo choices use distinct labelled SVG pictograms; all 21 categories share one vector symbol set and concrete descriptions. The future Google-hosted report can load the same public renderer modules, with its bundled 2D outline fallback if its sandbox cannot import them. Live Google deployment is not part of this release.

### v0.5.6 — Ward-centric public map

Both public renderers and the reporting picker use polygon-clipped presentation geography. The verified October 2025 outline is bundled in deployment builds; if no trusted boundary can be loaded, exterior vectors remain hidden. The 3D ward footprint has a translucent holographic boundary curtain; 2D retains a prominent outline. Original OSM acquisition, reporting taxonomy, privacy checks and private evidence contracts are unchanged. Regenerate and redeploy the Apps Script form separately to pick up template and icon changes. 

### v0.5.7 — Geographic fidelity and context

- Retains the pinned approximate October 2025 electoral polygon and holographic boundary. Bright interior geometry remains the sole reportable jurisdiction; muted nearby roads, footpaths, vegetation and named places are orientation context only. Context is bounded by the actual available extract and a maximum 300 m padded bounding rectangle, not a new electoral boundary.
- Requests road, building, tree, vegetation and named place data from OSM. Falls back to split queries, a current public Geofabrik raw extract, then verified reusable data or OpenFreeMap tiles. The manifest reports actual versus requested extent, counts, acquisition mode, prior snapshot date and mapped orientation names. Tile name anchors do not invent duplicate road centrelines.
- Individual tree points, mapped rows and vegetation areas are distinct. Tree height and canopy use mapped tags where available and estimates otherwise; no invented tree coordinates. Mapped trees are not a complete inventory. Accurate individual-tree coverage requires a licensed census or field-verified geospatial data.
- Both 3D and 2D have shared collision-aware labels and context; outside clicks do not change the issue pin. No evidence schema or MLOps changes.

### v0.6.1 — Unified civic workspace and reviewed geography

Map and live board now share one responsive workspace; the reporting CTA directly opens the configured intake or the standalone evaluation form. The old Worst spots ranking is removed, while privacy-preserving aggregate markers remain an optional map layer. Published case landmarks can orient the map only when unambiguous. Static snapshots display publication time, not claimed real-time updates. A selected public map point is handed to the same-origin evaluation form once using short-lived tab storage; no coordinates appear in URLs.

See [geography/README.md](geography/README.md) for the independently versioned geographic release contract and private HITL handoff. The release starts empty until real rights-cleared sources and field surveys are independently approved. The approximate existing boundary remains active. Apps Script templates must be regenerated and redeployed separately for configured production intake.

### v0.6.2 — Continuous Mumbai neighbourhood map

- Screenshot presets: public 36° bearing / 40° elevation; reporting 68° / 40°. Fit Ward resets to its own preset and fits projected ward geometry for the viewport. Pan, zoom, rotate, north and tilt remain available.
- The ward detail snapshot remains authoritative for local display, together with independently approved geographic assets. An independently checksummed regional OSM display snapshot targets a 2 km margin around the ward extent using OpenFreeMap vector data, bounded split Overpass queries, or an explicitly reused prior snapshot. Only actual available coverage is rendered. No entire-Mumbai coverage claim.
- Exterior features include muted extruded buildings, roads, footpaths, vegetation, water and place labels on a neutral cartographic surface. Exterior detail is clipped to the available context extent, with no duplicate regional surfaces over the core snapshot. Tile-derived IDs are display-only. The ground is a map surface, not a survey of land or terrain.
- Both renderers retain the precise approximate electoral polygon, holographic wall / outline and ward-only selection. Visible context meshes do not allow click-through reporting. If regional acquisition is unavailable, display local context instead. No raw civic evidence, private locations or report schemas change.
- A separate regional snapshot file is available at data/mumbai-context.json; successful verified snapshots can be cached offline. Source acquisition and fallback status are recorded in CI. No fabricated geography is introduced.

### Renderer stability hotfix (v0.6.2.1)

The Leaflet Canvas context owns dependent paths. Dispose those paths before removing the renderer and map, preventing scheduled redraws from accessing a deleted canvas context during 2D/3D switches. The reporting fallback uses the same ordering. Browser qualification remains required before deployment.

The teardown-order-only candidate still failed CI with clearRect. Regional context now uses a shared SVG renderer in both 2D paths; no Canvas context is created by Leaflet. This deliberately prioritises stable fallback over Canvas throughput. Three.js remains primary.

### v0.6.3–v0.6.4 — Modular urban scene foundation

The same Three.js entry point drives public and reporting maps. Geometry, UV-preserving batching, PBR colour mixing, ward mask, terrain sampling, continuous tiled ground and boundary geometry are separated into small modules. Ward focus is the default; natural, tint, multiply, replace and monochrome are selectable. The legal/reportable area remains the original approximate electoral polygon checked on the CPU. Geometry stays OSM/review-derived; facade patterns are illustrative.

Only `scene-assets/current.json` is permitted as a public raster release. The empty release is intentional until the private repository supplies a reviewed bundle. SHA-256, bounds, provenance, dimensions, byte counts and independent approval metadata are validated before building. A reviewed DTM (not an uncorrected DSM) must cover the entire displayed area; otherwise use flat ground. Reviewed RGB imagery is only blended into horizontal land/water materials, not claimed as facade or individual-tree textures. No external satellite requests from browsers. See the private raster workflow documentation.

### v0.6.5 — Architectural geometry and materials

Source-derived building total height includes roof height. Raised parts respect min_height/building:min_level. Flat, skillion, rectangular gabled and rectangular pyramidal roofs are supported; unsupported or ambiguous roofs retain a flat cap at total height. Courtyards stay open. Façades and roofs have separate geometry, floor-aligned UVs and vertex colours derived from mapped colour or a labelled representative material. No facade photographs or invented architectural detail.

For 3D, the original local building footprint is retained across the ward wall; only the acquisition extent clips it. Geometric containment associates parts with a parent outline; full coverage suppresses the parent and partial coverage retains only the uncovered estimated envelope. Overlapping vertically stacked parts remain separate. 2D and report membership continue to use clipped geography and the unchanged ward polygon. Source data and review state are not altered. Architectural coverage counts are recorded in acquisition logs and Data & privacy. Roof/part metadata is accepted in reviewed geographic releases only for building assets.

### v0.6.6 — Consistent identity, road fidelity and vegetation

The public map, evaluation form and Apps Script report/board share one brand markup and stylesheet. Report/board navigation returns to the unified Ward 60 workspace; the obsolete separate map/board tabs are gone.

Roads retain source centrelines and mapped road-area polygons. Explicit width (including metric and feet) takes precedence; lanes and highway class supply labelled estimates. Zoom-aware 2D styling, metre-space 3D ribbons, surface hierarchy and underground handling improve visual fidelity without inventing alignments or bridge elevations. A smaller independent road refresh can supplement a reused OSM snapshot; source timestamps disclose degraded coverage. Private dated Sentinel-2 overlays support human-reviewed geometry corrections, not automatic road tracing at 10 m resolution.

Mapped trees use shared spatially batched InstancedMesh geometry; palm/conifer proxies are selected only from source taxonomy/leaf tags. Generic broadleaf is illustrative. No additional trees are generated from vegetation polygons or satellite classification. Mangrove-tagged polygons have a distinct surface treatment. The MLOps two-month imagery series and road review register are private evidence; publish an independently reviewed raster or road revision only through the existing contracts.

### v0.6.7 — In-view geographic intelligence

The optional In view panel projects the actual Three.js camera frustum onto the horizontal reference plane (target elevation with a DTM), or uses Leaflet's geographic viewport. It intersects that footprint with the approximate electoral polygon and queries a bounded spatial grid over ward-clipped source features. Geometry is clipped before counting or measuring; overlapping mapped vegetation polygons are unioned. Counts are mapped source features, not unique physical buildings or complete tree census. Road lengths sum mapped centrelines, not surveyed carriageway lengths. The overview is a lightweight north-up SVG of the actual geometry. No line-of-sight claim. All analytics are local and debounced; no processing while closed. Civic statistics count only whole already published aggregate cells whose centres fall within the footprint and ward. No published snapshot means unknown rather than zero; no board-filter disaggregation. Report picker and eligibility are unchanged.

### v0.6.8 — Stable rotation and optional scene quality

The 3D-only land-cover catalogue partitions overlapping polygons (water, mangrove, vegetation, generic land use in priority order) without changing source geometry, statistics or report jurisdiction. Same-class overlaps resolve deterministically; skipped invalid display surfaces are counted. Roads use stable display strata, with casings below fills and a separate bridge order (not measured bridge heights). The camera fits its near/far range to the actual projected height slab and avoids drawing-buffer resets during rotation. Fit view remains framed as bearing/tilt changes; two-finger gestures preserve their reference-plane midpoint. Boundary scanlines are antialiased.

Economy, Balanced (default), Enhanced share source geometry. Instanced tree meshes change between detailed/coarse geometry with hysteresis based on metres per pixel, maintaining instance IDs. Façade detail is reduced at overview scales; analytic facade-base shading is not SSAO. Enhanced enables bounded directional PCF shadows at close zoom only, and disables them when context is hidden. No new satellite approvals or terrain measurements. Diagnostics report renderer submission CPU time, draw calls and triangles, not GPU timings or sustained device FPS. Public and report rotation tests cover a full turn; a separate synthetic WebGL pixel regression checks overlapping water/land surfaces at the screenshot bearings.

### v0.7.0-rc.1 — Shared citizen footer and streamed scene geometry

The public workspace, evaluation form and generated Apps Script report/board share a single centred footer: `CIMUMW60 · Public reporting · v<package version>`. Data & privacy remains available via the header information control and `#privacy`; repository and source links remain in that page. Existing consent notices and attribution remain unchanged.

The first v0.7.0 release candidate uses camera-driven mesh residency for surrounding building and individual tree geometry. The source vector catalogue remains resident, and core Ward 60, roads, continuous land cover and the wall remain loaded. Whole footprints belong to exactly one spatial tile; visible tiles are built in bounded batches, offscreen meshes use a 16-tile inactive LRU cache, and evicted GPU geometry is disposed without disposing shared materials. Exterior selection stays blocked and 3D picking waits for visible context to finish. This is geometry streaming, not yet network-level tile streaming. No changes to authoritative inventory or imagery approval.

### v0.7.0-rc.2 — Spatial network transport

The public build partitions the validated regional source into content-addressed spatial shards and a strict manifest. Up to four same-origin requests run concurrently, prioritised around Ward 60; each shard is verified and all source indices reconstructed in original order before the source checksum and normal geographic validation are applied. Complete validated releases are cached for offline use; the legacy monolithic snapshot remains a compatibility fallback. Whole raw OSM entities and relations are retained, so no tile-edge topology damage is introduced. This is bounded progressive acquisition of the entire regional source, not lazy camera-dependent network requests: full land-cover reconciliation and search require the complete catalogue. Camera-driven mesh residency remains independent.

### v0.7.0-rc.3 — Original botanical meshes

Replaces the old sphere/cone proxies with normalized branched bark and foliage geometry: broadleaf, feather palm, fan palm, flowering ornamental and conifer. Curved fronds, individual leaf blades, deterministic variations and vertex colour variation are original procedural art, not imported Esri assets or a survey. Each mapped tree uses two instanced mesh components at its source coordinate; close-view and coarse LODs retain the same identities and dimensions. Unknown taxonomy renders a generic broadleaf proxy but counts as unclassified in the In view panel. Exterior foliage retains muted natural colour in Ward focus. No generated tree positions or satellite-inferred species. Existing reviewed imagery rendering remains gated; an unapproved source cannot be promoted by these changes.

The optional Botanical appearance uses neutral building/ground materials and preserves foliage colour, like the reference's analytical presentation. The default Ward focus and camera presets are unchanged. CI renders a synthetic five-model specimen through the actual shader and geometry pipeline, compares its image against the same scene with trees hidden, verifies shadow/LOD switching and records triangle counts. Those specimens are test-only, not Ward 60 records or a tablet performance guarantee.

### v0.7.0-rc.4 — Original urban surface materials

Source-derived wall/roof and road surface classes now select shared, deterministic, mipmapped linear-colour and illustrative height textures. Metre-space horizontal mapping keeps adjacent road ribbons consistent; facade UVs retain floor alignment and an identity-stable representative phase. Concrete, brick, glazing, metal, tile, asphalt, pavers and gravel textures are original generated material art, not photographs or measured material properties. No invented lane markings, geometry, roof equipment or road alignments. Ward focus retains detail with subdued context; Textured city preserves texture colour; Plain materials removes texture and bump without changing geometry; tint, multiply, replace, monochrome and Botanical remain supported. Road variants use bounded render-only depth offsets. Mapped vegetation polygons receive continuous canopy textures, not generated tree points or inferred counts. Economy disables texture contribution/bump, Balanced keeps mipmapped textures with close-view bump, Enhanced retains close-view shadows. Independent satellite release approval and building-specific source imagery remain necessary. Actual WebGL CI compares textured and plain frames at identical geometry and exercises all colour modes. A synthetic visual preview is retained outside Pages.

### v0.7.0-rc.5 — Plain-language transparency and close-up quality

Data & privacy explains the evaluation report flow, publication and map limitations first. Technical metrics are scoped and expandable. Unknown publication and unknown map data are distinct from zero. Point-of-interest labels no longer create grey sphere meshes. Unmapped pedestrian surfaces use neutral material; concrete joints are not invented, road bump is disabled and facade relief is bounded. Existing consent, source attribution, exact report membership and private review gates remain intact.

The close-up building mesh uses a shared exposure catalogue across all resident and streamed footprints. It suppresses overlapping coplanar wall height bands and hidden flat caps with deterministic ownership, preserving raised parts and the source inventory. Pitched neighbouring roofs use conservative solid-to-eave clipping; unresolved roof intersections remain review items. Retail frontage is illustrative and enabled only by explicit building-level retail tags, with no copied shop signage or guessed entrances. POI labels remain separate. The tests cover duplicate/adjacent/overlapping envelopes, stacked parts and retail ground-floor texture bounds.

Mapped road area surfaces take precedence over centreline display ribbons, while estimated areas stay below mapped roadway styling and pedestrian areas remain below vehicle road surfaces. A close-up WebGL regression compares two coincident envelopes with different source materials to a single isolated building at six bearings, including the reported close-up orientations. No source roads or building footprints are changed.

### v0.7.0-rc.6 — Road surfaces and junction continuity

Preserve available OpenMapTiles transportation subclasses, surface groups, ramps, one-way and structure attributes. Pedestrian streets have their own representative width, not the narrow footpath fallback. The renderer preserves the specified carriageway width, uses small external casings, rounded centreline ends and upward-facing geometry with continuous metre-space UVs. No artificial roads, lane markings, asphalt measurements or surveyed junction footprints are added. Raw OSM and reviewed geometry remain preferred; missing source geometry still requires a verified geographic release. The public and reporting 3D maps share the same renderer.

### v0.7.0-rc.7 — Lokhandwala Market Road corridor

The deployed RC6 raw OSM extract (2026-12-31T21:24:20Z; ODbL) maps Purshottam Tondan Marg as two one-way secondary concrete roads, one lane each, with separate footways. OSM ways 74866626, 1144606142, 1518009779 and footways 1340592813, 1340592806 provide the cross-section evidence. The 3D presentation estimates the paved envelope from the opposing carriageway and outer footway centrelines, retaining a representative 0.75 m central separation. A lane count is not a surveyed pavement width. Municipal divider improvement tender descriptions (October 2026) support retaining a divider: https://tendersniper.com/search/tenders/100-10-158383250-improvement-divider-cross-road-no-4-maharana-pratap and https://www.tenderdetail.com/Indian-Tenders/TenderNotice/57932017-08-10-2026 . Exact kerbs, divider width, openings, parking and surface condition require a verified survey. Concrete remains concrete, with a clearer neutral-grey material rather than terrain-coloured beige. The profile is limited to these source ways, fails closed on absent/changed evidence and defers to mapped widths. Source geometry, labels, statistics, 2D routes, report locations and private MLOps data are unchanged.

### v0.7.0-rc.8 — Road network presentation and private review

All mapped roads and paths use source surface classes, full-width continuous meshes and world-metre texture coordinates. Vehicle-class roads use mapped width first, then conservative lane/class estimates, or a bounded cross-section inferred from persistent, same-grade opposite one-way ways with a shared name/ref, and/or explicitly mapped sidewalks on both sides. The RC7 Market Road source reference remains as a regression. Missing evidence, ramps, roundabouts, tunnels and bridges do not get inferred divided corridors. Private/restricted vehicle roads remain visible but are not represented as legally public routes. Reviewed road area polygons and carriageway widths are supported by both repositories. Every mapped road (including unnamed roads and surrounding context) is inventoried for private review; estimates are never measured GIS widths, access certifications, or training labels. See the private MLOps road-network audit and cross-repository parity tests.
