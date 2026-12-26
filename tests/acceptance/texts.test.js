// fikua/fikua-starflux-web#14: what the roadmap and the download block say.
// Examples 2 and 6, and the command of example 7, which a person tries on a Mac.
const assert = require('node:assert/strict');
const { describe, test } = require('node:test');
const { LANGS, latestIs, newSite, readPage } = require('./support.js');

// January to December in ca, es, en and fr.
const MONTHS = [
  'gener|enero|january|janvier', 'febrer|febrero|february|février', 'març|marzo|march|mars', 'abril|april|avril',
  'maig|mayo|may|mai', 'juny|junio|june|juin', 'juliol|julio|july|juillet', 'agost|agosto|august|août',
  'setembre|septiembre|september|septembre', 'octubre|october|octobre', 'novembre|noviembre|november', 'desembre|diciembre|december|décembre',
].map(names => new RegExp(`^(?:${names})$`, 'i'));

// The dates of a text that are not in the future. A month counts from its first
// day, and a year with no month when it ends.
function pastDates(text, now = new Date()) {
  const past = [];
  const isPast = (year, month) => new Date(Number(year), month, 1) <= now;
  const rest = text
    .replace(/(\p{L}+)(?:\s+(?:de\s+|del\s+)?|\s+d')(\d{4})(?!\d)/gu, (all, word, year) => {
      const month = MONTHS.findIndex(m => m.test(word));
      if (month < 0) return all;
      if (isPast(year, month)) past.push(all);
      return '';
    })
    .replace(/(?<!\d)(\d{4})-(\d{2})(?:-\d{2})?(?!\d)/g, (all, year, month) => {
      if (isPast(year, month - 1)) past.push(all);
      return '';
    })
    .replace(/(?<!\d)(?:\d{1,2}\/)?(\d{1,2})\/(\d{4})(?!\d)/g, (all, month, year) => {
      if (isPast(year, month - 1)) past.push(all);
      return '';
    });
  for (const [year] of rest.matchAll(/(?<![\d.])20\d{2}(?![\d.]*\d)/g)) if (Number(year) < now.getFullYear()) past.push(year);
  return past;
}

// "Not yet compared", in one sentence.
const NOT_YET = {
  ca: /encara no|encara s'han de|pendents? de/i,
  es: /todavía no|aún no|todavía hay que|pendientes? de/i,
  en: /not yet|n't yet|(?:have|has) not\b.*\byet|(?:still|yet) (?:have |has )?to be/i,
  fr: /pas encore|encore à|doivent encore|restent? à/i,
};
const FIRST_VERSION_TO_COME = /primera versi|premi[eè]re version|first\b.*\brelease/i;

// The published application is starflux.app, in lower case.
const OPEN_ON_MAC = 'xattr -cr /Applications/starflux.app';

describe('What the web says', { concurrency: 4 }, () => {
  async function publishedSite(t) {
    const site = await newSite(t, latestIs('0.3.0'));
    const { code, output } = await site.build();
    assert.equal(code, 0, `the web is generated:\n${output}`);
    return site;
  }

  test('Example 2: the roadmap has no past dates, and the next step is to compare the results with FotoDif', async t => {
    const site = await publishedSite(t);
    for (const lang of LANGS) {
      await t.test(lang, () => {
        const page = readPage(site, lang);
        const roadmap = page.section('roadmap');
        assert.notEqual(roadmap, '', 'the page has a roadmap');
        assert.equal(page.nextSteps.length, 1, 'the roadmap has one next step');
        const [next] = page.nextSteps;
        assert.match(next, /FotoDif/);
        assert.match(next, /compar|valida/i);
        assert.doesNotMatch(next, FIRST_VERSION_TO_COME, 'the first version is not a next step: it is published');
        assert.deepEqual(pastDates(roadmap), [], `past dates in: ${roadmap}`);
      });
    }
  });

  test('Example 6: the download block says that the results have not been compared with FotoDif yet', async t => {
    const site = await publishedSite(t);
    for (const lang of LANGS) {
      await t.test(lang, () => {
        const download = readPage(site, lang).section('download');
        assert.notEqual(download, '', 'the page has a download block');
        const sentences = download.split(/(?<=[.!?])\s+/);
        assert.ok(sentences.some(s => /FotoDif/.test(s) && /compar/i.test(s) && NOT_YET[lang].test(s)), `it says it in one sentence:\n${download}`);
      });
    }
  });

  test('Example 7: the download block gives the exact command to open the application on a Mac', async t => {
    const site = await publishedSite(t);
    for (const lang of LANGS) {
      await t.test(lang, () => {
        const download = readPage(site, lang).section('download');
        // Each command is xattr and what follows, up to the end of the path.
        assert.deepEqual(download.match(/xattr(?: -\w+)*(?: [\w./]*\w)?/g), [OPEN_ON_MAC], `it gives it once:\n${download}`);
      });
    }
  });
});
