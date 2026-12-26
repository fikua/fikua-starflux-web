// The latest stable release of Starflux, read when the site is built: the
// visitor's browser never contacts GitHub. `releases/latest` redirects to the
// tag of that release; GitHub leaves out drafts and pre-releases. It is not the
// REST API, whose anonymous limit is shared by every job of a runner's address.
const LATEST_URL = 'https://github.com/fikua/fikua-starflux/releases/latest';

// Older releases can give wrong magnitudes without any warning
// (fikua-starflux#1): the site never offers one of them.
const FIRST_RELIABLE = [0, 3, 0];

const ATTEMPTS = 3;
const TIMEOUT_MS = 5000;
const PAUSE_MS = 500;

const TAG_URL = /^https:\/\/github\.com\/fikua\/fikua-starflux\/releases\/tag\/v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function versionFromTagUrl(location) {
  const match = TAG_URL.exec(location ?? '');
  if (!match) throw new Error(`no stable release tag in "${location ?? ''}"`);
  const version = match.slice(1).join('.');
  const firstDifference = match.slice(1).map((n, i) => Number(n) - FIRST_RELIABLE[i]).find(d => d !== 0) ?? 0;
  if (firstDifference < 0) throw new Error(`${version} must not be used to measure`);
  return version;
}

async function redirectOf(url) {
  const response = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status !== 302 && response.status !== 301) throw new Error(`status ${response.status}`);
  return response.headers.get('location');
}

/** X.Y.Z, or an error: the caller must not publish a page without the version. */
async function latestVersion(url = process.env.STARFLUX_LATEST_URL || LATEST_URL) {
  let location;
  for (let attempt = 1; ; attempt++) {
    try {
      location = await redirectOf(url);
      break;
    } catch (e) {
      if (attempt === ATTEMPTS) throw new Error(`cannot read the latest release from ${url}: ${e.cause?.message ?? e.message}`);
      await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
    }
  }
  return versionFromTagUrl(location);
}

module.exports = { latestVersion };
