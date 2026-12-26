# fikua-starflux-web

Landing page for [Starflux](https://github.com/fikua/fikua-starflux), served at **<https://starflux.fikua.com>**, in English, Spanish, Catalan, and French.

Starflux is an open-source native desktop app for differential aperture photometry on FITS image series (exoplanet transits, variable stars, asteroid occultations), coordinated by [Fikua](https://fikua.com). This site describes the product and links to the platform downloads (macOS / Windows / Linux) published on the [fikua-starflux releases page](https://github.com/fikua/fikua-starflux/releases).

## What lives here

```text
.
├── content/               One JSON file per language: en.json, es.json, ca.json, fr.json
├── templates/
│   ├── base.html           Shared shell: header and footer of the Fikua sites
│   └── home.html           Page content: hero, instrumentation, pipeline, download, roadmap
├── assets/
│   ├── css/main.css        Observatory/instrument-panel aesthetic (own palette, not Fikua's)
│   ├── js/main.js          Smooth scroll
│   ├── fonts/              Geist (SIL OFL), served from this site: no request to a font service
│   └── img/favicon.svg
├── public/
│   └── 404.html            Served at the root regardless of language
├── build.js                Renders content × templates → dist/{en,es,ca,fr}/index.html
├── latest-version.js       Reads the latest stable version of Starflux from GitHub, at build time
├── tests/acceptance/       What the site must say, run against a local copy of the GitHub answer
└── wrangler.toml
```

`dist/` is generated (gitignored) — run the build before deploying or previewing.

## Build & preview

```bash
npm run build   # renders dist/
npm run dev     # build + rebuild on change
npm test        # acceptance tests
```

The build needs network: it asks GitHub for the latest version. `STARFLUX_LATEST_URL` replaces that address, for the tests.

`dist/index.html` is a script-based redirect to the visitor's preferred language (falling back to English); each `dist/<lang>/index.html` is a fully static page.

## Hosting

- **Production:** Cloudflare Workers Static Assets (project `fikua-starflux-web`), custom domain `starflux.fikua.com`, serving `dist/`.
- **Deploy:** every push to `main` runs `.github/workflows/deploy.yml`: `node build.js`, then `wrangler deploy` (shared `worker-deploy.yml` of `fikua-platform-ci-workflows`, fikua-docs ADR 0019).
- **Daily rebuild:** `.github/workflows/daily-rebuild.yml` starts that same deploy once a day, so the site shows a new version of Starflux without a commit here. If GitHub does not answer, the build fails and the published site stays as it was.
- **DNS:** Workers custom domains manage their own hostname — no separate DNS record is declared in `fikua-platform-iac` (see that repo's `tofu/cloudflare-fikua-com.tf` for why).

## Content updates

Download links point at `fikua-starflux`'s GitHub Releases rather than hard-coded asset URLs, and the version number is read at build time (`{version}` in `content/*.json`). Nothing here needs updating when a new version ships — only when the platform matrix itself changes (README.md in `fikua-starflux` is the source of truth for supported platforms). Adding a fifth language means a new `content/<lang>.json` plus adding the code to `LANGS` in `build.js`.

## Brand and legal texts

The header and the footer follow fikua-docs `docs/brand.md`, "Webs"; the colours and the illustration are Starflux's own. The site stores nothing and has no analytics, so it uses the shared legal notice and privacy policy of fikua.com (fikua-docs `docs/legal.md`).

## License

Apache-2.0. See [LICENSE](LICENSE).
