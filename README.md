# CIMUMW60 — Civic Intelligence Mumbai Ward 60

v0.5.1. Public browser map, anonymous reporting and reviewed civic board.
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
