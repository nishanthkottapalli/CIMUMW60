# Public development

The public map controller is src/public-app.mjs. Shared GIS math, Leaflet and Three.js renderers remain in src/. Google/server contains the private-helper and public-RPC intake logic; Google/client contains the generated reporting and board HTML templates. Run npm test, npm run build:google, npm run build:pages and npm run browser. Admin and MLOps regressions run in the private repository. All CI fixtures are synthetic and must never populate the public register.
