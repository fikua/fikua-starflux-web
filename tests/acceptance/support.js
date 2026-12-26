// Runs the real `npm run build` in a copy of the repository, against a local
// server that plays the address of GitHub with the latest release. Nothing
// reaches the internet: any other address goes to a proxy that refuses it.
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
    socket.destroy();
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
  t.after(async () => {
    await Promise.all([stop(github), stop(outside)]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return site;
}

function runBuild(site, env) {
  return new Promise((resolve, reject) => {
    // Its own process group, to stop npm and the build together.
    const child = spawn('npm', ['run', 'build'], { cwd: site.dir, env, detached: true });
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
      const outside = site.outside.length ? `\nIt tried to reach: ${site.outside.join(', ')}` : '';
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
    .replace(/<\/?(?:a|span|strong|em|code|b|i)\b[^>]*>/gi, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all)
    .replace(/\s+/g, ' ')
    .trim();
}

function readPage(site, lang) {
  const html = fs.readFileSync(path.join(site.dist, lang, 'index.html'), 'utf8');
  const sectionHtml = id => html.match(new RegExp(`<section[^>]*\\bid="${id}"[\\s\\S]*?</section>`))?.[0] ?? '';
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
