// fikua/fikua-starflux-web#14: which version of Starflux the web says.
// Examples 1, 3, 4, 5 and the "must never happen".
const assert = require('node:assert/strict');
const path = require('node:path');
const { describe, test } = require('node:test');
const { ROOT, LANGS, RELEASES, STATE, redirectTo, latestIs, status, noAnswer, newSite, putPublished, snapshot, readPage } = require('./support.js');
const { readWorkflows, isDaily, whyItDoesNotDeploy } = require('./workflows.js');

// Texts that say that there is nothing to download yet.
const NO_VERSIONS = {
  ca: /\bcap versió|\bno hi ha (?:encara )?versions|quan (?:surti|es publiqui)/i,
  es: /\bninguna versión|\bno hay (?:todavía |aún )?versiones|(?:en cuanto|cuando) (?:se publique|salga)/i,
  en: /\bno (?:releases?|versions?)\b(?! date)|\bnot (?:yet )?(?:released|published)|\bonce [^.]*\b(?:ships|is (?:out|released|published))/i,
  fr: /\baucune version|\bpas (?:encore )?de version|\bdès que [^.]*publiée/i,
};
const V020 = /(?<![\d.])v?0\.2(?:\.0)?(?!\.?\d)/;

async function publish(site) {
  const { code, output } = await site.build();
  assert.equal(code, 0, `the web is generated:\n${output}`);
}

function assertSays(site, lang, version) {
  const page = readPage(site, lang);
  assert.ok(page.text.includes(STATE[lang](version)), `the page in ${lang} says "${STATE[lang](version)}". It says:\n${page.text}`);
  return page;
}

// Nothing is published, and what was there is still there.
async function assertStaysAsItWas(site, { asked = true } = {}) {
  putPublished(site);
  const before = snapshot(site.dist);
  const { code, hung, output } = await site.build();
  assert.equal(hung, false, `the build ends:\n${output}`);
  assert.notEqual(code, 0, `the build fails, so that nothing is published. It ended well:\n${output}`);
  if (asked) assert.ok(site.asked > 0, `the build asks for the latest version:\n${output}`);
  assert.deepEqual(snapshot(site.dist), before, 'dist/ is as it was');
}

describe('Which version the web says', { concurrency: 8 }, () => {
  test('Example 1: with 0.3.0 as the latest version, the page says "Version 0.3.0 · in testing" and no text says that there are no versions', async t => {
    const site = await newSite(t, latestIs('0.3.0'));
    await publish(site);
    for (const lang of LANGS) {
      await t.test(lang, () => {
        const page = assertSays(site, lang, '0.3.0');
        assert.doesNotMatch(page.text, NO_VERSIONS[lang]);
        assert.ok(page.links.some(l => l.startsWith(`${RELEASES}/latest`) || l.startsWith(`${RELEASES}/tag/v0.3.0`) || l.startsWith(`${RELEASES}/download/v0.3.0/`)), 'the page links to the download');
      });
    }
  });

  test('Example 1: the version is the one of fikua/fikua-starflux on GitHub, and no other place is asked', async t => {
    const site = await newSite(t, latestIs('9.9.9'));
    const { requests, output } = await site.requestsByDefault();
    assert.deepEqual([...new Set(requests)], [`${RELEASES}/latest`], `what the build asks for:\n${output}`);
    assert.deepEqual([...new Set(site.outside)], ['github.com:443'], 'what leaves the machine');
  });

  test('Example 1 (how): the state is called "in testing" everywhere, never "alpha" or "beta"', async t => {
    const site = await newSite(t, latestIs('0.3.0'));
    await publish(site);
    for (const lang of LANGS) {
      await t.test(lang, () => {
        const { html } = readPage(site, lang);
        assert.deepEqual(html.match(/[^<>]*(?<!\p{L})(?:alpha|b[eê]ta)(?!\p{L})[^<>]*/giu) ?? [], []);
      });
    }
  });

  test('Example 3: when 0.4.0 comes out, the next generation of the web says 0.4.0 and nobody touches it', async t => {
    const site = await newSite(t, latestIs('0.3.0'));
    await publish(site);
    for (const lang of LANGS) assertSays(site, lang, '0.3.0');
    // 0.10.0: the numbers are not single digits. 1.0.0: newer, with smaller numbers after the first.
    for (const [old, version] of [['0.3.0', '0.4.0'], ['0.4.0', '0.10.0'], ['0.10.0', '1.0.0']]) {
      site.answer = latestIs(version);
      await publish(site);
      for (const lang of LANGS) {
        const page = assertSays(site, lang, version);
        // The roadmap can tell the history.
        assert.ok(!page.withoutSection('roadmap').includes(old), `the page in ${lang} still says ${old}`);
        assert.deepEqual(page.links.filter(l => l.includes(`v${old}`)), [], `links in ${lang} to ${old}`);
      }
    }
  });

  test('Example 3: the web is generated and published at least once a day', () => {
    const workflows = readWorkflows(ROOT);
    const daily = Object.entries(workflows).filter(([, workflow]) => isDaily(workflow));
    assert.notDeepEqual(daily, [], 'a workflow with a daily schedule');
    const reasons = daily.map(([name, workflow]) => [name, whyItDoesNotDeploy(workflow)]);
    assert.ok(reasons.some(([, why]) => why.length === 0), `a daily workflow starts the deploy:\n${reasons.map(([name, why]) => `${name}: ${why.join('; ')}`).join('\n')}`);

    const deploy = workflows['deploy.yml'];
    assert.ok(deploy, 'there is a deploy.yml');
    assert.ok('workflow_dispatch' in deploy.on, 'deploy.yml can be started by another workflow');
    // Any version of it: Renovate updates the SHA.
    const publishes = Object.values(deploy.jobs).filter(job => !job.if && job.uses?.startsWith('fikua/fikua-platform-ci-workflows/.github/workflows/worker-deploy.yml@'));
    assert.equal(publishes.length, 1, 'deploy.yml publishes with worker-deploy.yml, with no condition');
  });

  test('Example 4: with a draft or a pre-release after it, the web still says the latest stable version', async t => {
    const newer = [{ tag_name: 'v0.4.0-rc.1', prerelease: true, draft: false }, { tag_name: 'v0.5.0', prerelease: false, draft: true }];
    const site = await newSite(t, (req, res) => {
      if (req.url === '/fikua/fikua-starflux/releases/latest') return latestIs('0.3.0')(req, res);
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(newer));
    });
    await publish(site);
    for (const lang of LANGS) {
      const page = assertSays(site, lang, '0.3.0');
      assert.doesNotMatch(page.text, /0\.4\.0|0\.5\.0/);
    }
  });

  test('Example 4: a pre-release given as the latest version is not published', async t => {
    await assertStaysAsItWas(await newSite(t, latestIs('0.4.0-rc.1')));
  });

  const FAILURES = {
    'error 404': status(404),
    'error 429': status(429),
    'error 500': status(500),
    'error 503': status(503),
    'a page and no redirect': status(200),
    'no answer': noAnswer,
    'a redirect to the list, as with no releases': redirectTo(RELEASES),
    'a redirect to nowhere': redirectTo(undefined),
    'a tag with no number': redirectTo(`${RELEASES}/tag/v`),
    'an empty tag': redirectTo(`${RELEASES}/tag/`),
    'a tag that is not a version': redirectTo(`${RELEASES}/tag/nightly`),
    'a tag with half a version': redirectTo(`${RELEASES}/tag/v0.4`),
    'a tag with something after the version': redirectTo(`${RELEASES}/tag/v0.4.0%3Cb%3E`),
  };
  for (const [failure, answer] of Object.entries(FAILURES)) {
    test(`Example 5: GitHub fails when the web is generated (${failure}): the web stays as it was`, async t => {
      await assertStaysAsItWas(await newSite(t, answer));
    });
  }

  test('Example 5: GitHub fails when the web is generated (connection refused): the web stays as it was', async t => {
    const site = await newSite(t, noAnswer);
    await site.refuseConnections();
    await assertStaysAsItWas(site, { asked: false });
  });

  test('Example 5: GitHub fails twice and then answers: the web is published with the version', async t => {
    const site = await newSite(t, (req, res) => (site.asked <= 2 ? status(503) : latestIs('0.3.0'))(req, res));
    await publish(site);
    for (const lang of LANGS) assertSays(site, lang, '0.3.0');
  });

  const OTHER_PLACES = {
    'another repository': 'https://github.com/otro/repo/releases/tag/v7.0.0',
    'another server': 'https://example.com/fikua/fikua-starflux/releases/tag/v9.9.9',
  };
  for (const [place, address] of Object.entries(OTHER_PLACES)) {
    test(`Example 5: the answer is a version of ${place}: the web stays as it was`, async t => {
      await assertStaysAsItWas(await newSite(t, redirectTo(address)));
    });
  }

  test('Never: the web recommends 0.2.0 (the latest version is 0.3.0)', async t => {
    const site = await newSite(t, latestIs('0.3.0'));
    await publish(site);
    for (const lang of LANGS) {
      const page = readPage(site, lang);
      assert.doesNotMatch(page.text, V020);
      assert.deepEqual(page.links.filter(l => V020.test(l)), []);
    }
  });

  test('Never: the web recommends 0.2.0 (GitHub says that it is the latest version)', async t => {
    // The download links go to the latest version, so a page published now would recommend it.
    await assertStaysAsItWas(await newSite(t, latestIs('0.2.0')));
  });

  test("Never: the visitor's browser connects to GitHub; there are only links to click", async t => {
    const site = await newSite(t, latestIs('0.3.0'));
    await publish(site);
    const files = Object.entries(snapshot(site.dist)).filter(([name]) => /\.(html|css|js|svg)$/.test(name));
    for (const lang of LANGS) assert.ok(files.some(([name]) => name === path.join(lang, 'index.html')), `there is a page in ${lang}`);
    for (const [name, content] of files) {
      const loads = content
        .replace(/<!--[\s\S]*?-->/g, '')
        // Data for search engines: the browser does not run it.
        .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
        // Where a link goes; the rest of the link stays (ping, onclick...).
        .replace(/(<a\b[^>]*?)\shref="[^"]*"/g, '$1');
      // The text of a page can say GitHub; its tags and scripts cannot.
      const active = name.endsWith('.html') ? [...loads.matchAll(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]*>/g)].map(m => m[0]) : [loads];
      assert.deepEqual(active.filter(part => /github/i.test(part)), [], `${name} makes the browser go to GitHub`);
    }
  });
});
