// Runs the real build (what `npm run build` does) in a copy of the repository,
// against a local server that plays the address of GitHub with the latest
// release. Nothing reaches the internet: any other address goes to a proxy that
// refuses it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const LANGS = ['ca', 'es', 'en', 'fr'];
const RELEASES = 'https://github.com/fikua/fikua-starflux/releases';
// A build that waits longer than this for GitHub is hung.
const BUILD_LIMIT_MS = 30_000;

const STATE = {
  ca: v => `Versió ${v} · en proves`,
  es: v => `Versión ${v} · en pruebas`,
  en: v => `Version ${v} · in testing`,
  fr: v => `Version ${v} · en phase de test`,
};

// How GitHub answers to "which is the latest release?".
const redirectTo = location => (req, res) => res.writeHead(302, location === undefined ? {} : { location }).end();
const latestIs = version => redirectTo(`${RELEASES}/tag/v${version}`);
// The body has a version on purpose: an error page is not a source of versions.
const status = code => (req, res) => res.writeHead(code, { 'content-type': 'text/html' }).end('<a href="/fikua/fikua-starflux/releases/tag/v9.9.9">v9.9.9</a>');
const noAnswer = () => {};

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

// A copy of the site, with its own GitHub. It is deleted when the test ends.
async function newSite(t, answer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starflux-web-'));
  const skip = new Set(['.git', 'node_modules', 'dist', '.wrangler', 'tests'].map(name => path.join(ROOT, name)));
  fs.cpSync(ROOT, dir, { recursive: true, filter: src => !skip.has(src) });

  const site = { dir, dist: path.join(dir, 'dist'), answer, asked: 0, outside: [] };
  const github = http.createServer((req, res) => {
    site.asked += 1;
    site.answer(req, res);
  });
  const outside = http.createServer((req, res) => {
    site.outside.push(req.url);
    res.writeHead(502).end();
  });
  outside.on('connect', (req, socket) => {
    site.outside.push(req.url);
    // An answer, not a cut: fetch opens the connection again and again after a cut.
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
  });
  const port = await listen(github);
  const proxy = `http://127.0.0.1:${await listen(outside)}`;
  const env = { ...process.env, STARFLUX_LATEST_URL: `http://127.0.0.1:${port}/fikua/fikua-starflux/releases/latest`, NODE_USE_ENV_PROXY: '1' };
  for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) env[name] = proxy;
  for (const name of ['NO_PROXY', 'no_proxy']) env[name] = '127.0.0.1,localhost';
  // Set by `node --test` for its own children.
  delete env.NODE_TEST_CONTEXT;

  const stop = server => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
  site.refuseConnections = () => stop(github);
  site.build = () => runBuild(site, env);
  // The build as in the deploy, with no address given. The proxy refuses it, so
  // it cannot end well: this tells what it asks for.
  site.requestsByDefault = async () => {
    const { STARFLUX_LATEST_URL, ...byDefault } = env;
    const { output } = await runBuild(site, byDefault, ['--require', path.join(__dirname, 'record-requests.js')]);
    return { output, requests: [...output.matchAll(/^REQUEST (.*)$/gm)].map(m => m[1]) };
  };
  t.after(async () => {
    await Promise.all([stop(github), stop(outside)]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return site;
}

// The deploy runs `npm run build`. The tests run the same file with this Node,
// so that script has to be exactly this one, with nothing before or after it.
function assertBuildScript(site) {
  const { prebuild, build, postbuild } = JSON.parse(fs.readFileSync(path.join(site.dir, 'package.json'), 'utf8')).scripts;
  assert.deepEqual({ prebuild, build, postbuild }, { prebuild: undefined, build: 'node build.js', postbuild: undefined }, 'the tests run what `npm run build` runs');
}

function runBuild(site, env, nodeOptions = []) {
  assertBuildScript(site);
  return new Promise((resolve, reject) => {
    // Its own process group, to stop the build and all that it starts.
    const child = spawn(process.execPath, [...nodeOptions, path.join(site.dir, 'build.js')], { cwd: site.dir, env, detached: true });
    let output = '';
    let hung = false;
    child.stdout.on('data', d => { output += d; });
    child.stderr.on('data', d => { output += d; });
    const timer = setTimeout(() => {
      hung = true;
      process.kill(-child.pid, 'SIGKILL');
    }, BUILD_LIMIT_MS);
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(timer);
      const outside = site.outside.length ? `\nIt tried to reach: ${[...new Set(site.outside)].join(', ')}` : '';
      resolve({ code, hung, output: `${output}${outside}` });
    });
  });
}

// What is published now: not a real build, so that any rebuild is noticed.
function putPublished(site) {
  for (const lang of LANGS) {
    fs.mkdirSync(path.join(site.dist, lang), { recursive: true });
    fs.writeFileSync(path.join(site.dist, lang, 'index.html'), `<!DOCTYPE html><p>${STATE[lang]('0.3.0')}</p>`);
  }
  fs.writeFileSync(path.join(site.dist, 'sitemap.xml'), '<urlset/>');
}

// Every file of a folder: its path and its content.
function snapshot(dir) {
  const files = {};
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files[path.relative(dir, file)] = fs.readFileSync(file, 'latin1');
  }
  return files;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·' };

// The text that a visitor reads in a piece of HTML.
function textOf(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(?:a|span|strong|em|code|b|i)\b[^<>]*>/gi, '')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all)
    .replace(/\s+/g, ' ')
    .trim();
}

function readPage(site, lang) {
  const html = fs.readFileSync(path.join(site.dist, lang, 'index.html'), 'utf8');
  const sectionHtml = id => html.match(new RegExp(String.raw`<section[^>]*\bid="${id}"[\s\S]*?</section>`))?.[0] ?? '';
  return {
    html,
    text: textOf(html),
    section: id => textOf(sectionHtml(id)),
    withoutSection: id => textOf(html.replace(sectionHtml(id), '')),
    // The steps of the roadmap marked as the next ones.
    nextSteps: [...sectionHtml('roadmap').matchAll(/<div class="roadmap-item is-next">([\s\S]*?)<\/div>/g)].map(m => textOf(m[1])),
    links: [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(m => m[1]),
  };
}

module.exports = { ROOT, LANGS, RELEASES, STATE, redirectTo, latestIs, status, noAnswer, newSite, putPublished, snapshot, readPage };
