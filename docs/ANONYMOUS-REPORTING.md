# v0.5.0 — anonymous reporting candidate

## Public and private boundaries

Pages serves the map and the anonymous form. No GitHub account, installation,
email, phone or real name is required. The submission endpoint is an independently
operated HTTPS service. GitHub Pages cannot receive report POSTs itself.
The build reads the public repository variable CIMUMW60_INTAKE_URL; this is a
URL, never a token. Without it, the form explicitly reports that online
submission is unavailable and cannot claim a report was received.

An anonymous receipt is a random UUID and 256-bit secret. The service stores
only the hash of the secret. Status lookup uses a POST body and exposes only
the receipt state, not descriptions, coordinates or evidence. Repeated exact
submissions with the same ID and secret are idempotent. A lost secret cannot
be recovered. No account is created. Network infrastructure can still process
IP addresses; do not claim network-level anonymity.

Only the selected issue location, category, observed time, condition, short
description and optional approved PNG derivative are accepted. Unknown fields
are rejected. No original image or EXIF is sent. Local masks and cropping
require the reporter to inspect the exact flattened pixels. The receiver
validates the metadata/chunks, size, checksum and decode. Identifying pixels
can still be missed: the team reviews every submission. Five person-conduct
categories are text-only. No offence or identity inference is performed.

## Run the intake service on your infrastructure

Use a single trusted Linux server, a dedicated non-root OS account, a valid
HTTPS certificate and a private file directory outside the checkout.

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r intake/requirements.txt
export CIMUMW60_DATA_DIR=/var/lib/cimumw60/intake
export CIMUMW60_BOUNDARY_FILE=/var/lib/cimumw60/ward60.geojson
export CIMUMW60_PUBLIC_ORIGIN=https://nishanthkottapalli.github.io
gunicorn --bind 127.0.0.1:8093 --workers 2 --threads 2 'intake.gateway:create_app()'
```

The operator must provide the real, verified, approximate October 2025 Ward
60 boundary with permission to use it. The service refuses startup without
valid input. No synthetic map or rectangle is a production ward boundary.

Review the templates in intake/deployment. The OpenResty configuration
requires an actual hostname, TLS certificate, firewall and disk limits.
Configure short retention for protected operational logs. Apply request
and concurrency limits at the proxy. CORS is not authentication or a
bot-prevention mechanism; rate limiting is necessary and not sufficient
for a sustained abusive workload. No direct internet access to port 8093.
Set CIMUMW60_INTAKE_URL to the real HTTPS base URL in repository Actions
variables when the service is deployed and verified. Do not configure
a local/test URL in the live workflow.

Reports are stored as atomic JSON files, including bounded Base64 approved
derivatives, under a lock. No database is required. Capacity defaults to
5,000 reports and 2 GiB; monitor disk usage, quotas and backups. This is a
single-server candidate, not a highly available or multi-tenant service.

## Internal HITL workflow

An authorised team member connects to the intake host using SSH. There are
no exposed admin REST endpoints. Export a bounded batch on that host:

```sh
python -m intake.admin --directory /var/lib/cimumw60/intake export --out /private/review-001.admin-intake.json
```

Transfer privately with SFTP. Open the local application, select private field
workspace and load the real geography. In Workspace, use Import anonymous
report batch. Each accepted submission becomes an unverified draft. Its
identifier equals the intake report reference, so re-imports do not create
duplicate cases. The local evidence file is the submitted derivative, not
the reporter's original photograph. Re-review its privacy before exporting
to CIMUMW60-MLOps, using the existing processing/review contracts.

Receipt statuses are set explicitly by the authorised team on the intake host;
they are not automatically changed by a prediction or a local civic state.
After human triage, the operator can set under_review, recorded, not_actionable
or closed through intake.admin status with a private reason. This candidate
uses deliberate manual status synchronisation. Do not claim the condition is
verified or resolved merely because an intake receipt says recorded or closed.

## Publication and operational release gates

No submission automatically enters Git, Pages, an AI training dataset or a
government complaint system. Do not commit raw report files, intake exports or
tracking secrets, even to the private MLOps repository. Training consent remains
separate. Publication of a reviewed civic summary requires a distinct policy
and approval process; the public publication manifest remains empty.

Before opening real intake, approve a retention/deletion and backup policy,
operator access and revocation, capacity/abuse handling, data protection notice
and actual-device acceptance. Provide a channel for privacy requests that does
not require a public identity. Test the real HTTPS endpoint and end-to-end
receipt flow, including error and retry behaviour. This branch is a code
candidate, not a live intake service.

## Tests

The candidate workflow runs Python policy/storage/gateway tests, existing app
and evidence regressions, and a browser roundtrip through a real local HTTP
server and private admin import. Tests use generated images and a test polygon;
they do not create real civic cases or deploy a public service.
