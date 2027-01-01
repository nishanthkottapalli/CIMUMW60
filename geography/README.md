# Reviewed geographic releases

The only approved release input to the public build is `geography/current.json`.
Start with the checked-in not_published envelope. No fake assets are included.

1. On a trusted operator workstation in CIMUMW60-MLOps, import source/survey
   candidates into the encrypted geographic register.
2. Two independent operator labels review source, rights, topology and public
   asset status. Accept only a fully approved candidate. Model-only candidates
   cannot be approved.
3. In field mode download the approved release. Verify the source licence and
   attribution; stage only the exported public JSON in this repository via a
   reviewed PR. Do not stage any survey source, evidence, identity or private log.
4. CI validates the exact allowlist and builds independent, checksummed GeoJSON
   layers under data/geography/ward60. Both public renderers and the reporting
   picker read the same validated release.

A stable `osm_ref` can replace the corresponding raw OSM feature. Other
approved assets supplement it; do not assume coincident assets are duplicates.
Context-only assets never enlarge the reportable ward. The pinned approximate
2025 electoral polygon remains active; a boundary candidate is reconciled
privately, not activated by a geographic release. A later coordinated boundary
release requires official verification, redistribution rights and alignment
of public and private intake validators.

An explicitly human-reviewed retirement is exported as a tombstone; only a stable linked OSM object is suppressed. Missing assets are never inferred to be removed. Model-only predictions cannot enter the public release.

### Legacy approximate boundary

The source publisher documents no explicit redistribution licence. The build
verifies the pinned source fixture privately and does not include a copy in
Pages by default. Runtime rendering uses the pinned publisher/mirror and its
local cache, subject to source terms. Only set the repository variable
`CIMUMW60_BOUNDARY_REDISTRIBUTION_CONFIRMED=1` after documenting permission for
redistribution of the exact source. This flag does not certify legal boundary
accuracy. A source outage without a trusted cached polygon must fail closed.
