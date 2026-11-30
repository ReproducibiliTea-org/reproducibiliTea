// Netlify bundles each function with esbuild before tracing node_modules, and
// esbuild hides CommonJS require() calls in src/lib/*.js behind a proxy the
// tracer can't follow. These static imports make sure the packages ship.
// Any package a src/lib file require()s must be listed here (see test).
// Dual ESM/CJS packages (e.g. mailgun.js) would ship only their ESM build, so
// load those with a dynamic import() at the call site instead (see mailer.js).
import 'diacritic';
import 'node-fetch';
import 'yaml';
