// Loaded in the build with --require: prints the address of every request, also
// of those that the proxy refuses. The proxy only sees the host. It changes
// nothing: Node itself announces the requests of fetch and of http(s).
const { subscribe } = require('node:diagnostics_channel');
const fs = require('node:fs');

const print = url => fs.writeSync(1, `REQUEST ${url}\n`);
subscribe('undici:request:create', ({ request }) => {
  // CONNECT is how fetch talks to the proxy.
  if (request.method !== 'CONNECT') print(`${request.origin}${request.path}`);
});
subscribe('http.client.request.start', ({ request }) => {
  if (request.method !== 'CONNECT') print(`${request.protocol}//${request.host}${request.path}`);
});
