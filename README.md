# Danny Dialog

The website of [Danny Dialog](https://www.youtube.com/@dannydialog), documentaries about the
peoples of Indonesia: **https://netnl.github.io/dialog/**

- `site/index.html` is the public page: the channel and its socials, on his floral batik, tone on tone in browns.
- `site/research/` is Danny's research app. It is **sealed**: everything it shows arrives as
  encrypted blobs in `site/research/enc/`, opened in the browser with a passcode. This repo
  holds no readable research. The text lives in a separate private repo and is sealed into this
  one by `scripts/research.py seal`.

GitHub Pages publishes `site/` on every push to `main` (`.github/workflows/pages.yml`). There is
no build step: what is in `site/` is what is served.

## Tools

```
python3 scripts/research.py check            the research text: sources, citations, dates
python3 scripts/research.py seal             seal it into site/research/enc/ (passcode in .dev.vars)
python3 scripts/research.py serve            opens cited source files on Danny's PC (127.0.0.1:8130)
node scripts/test-research-photos.mjs        Python seals a photo, the browser's seal.js opens it
python3 scripts/gen-research-map.py          rebuilds the province map (site/research/map-*.js)
```

`.dev.vars` holds `DIALOG_KEY` and is never committed. The crypto (`scripts/seal.py` writing,
`site/research/lib/seal.js` reading) is PBKDF2-SHA256 at 600,000 rounds into AES-256-GCM, with
blob names that are HMACs under the key: without the passcode the files are noise and their
names say nothing.

## Credits

Fonts: Fraunces and Source Serif 4 (SIL Open Font License). Markdown: marked (MIT,
`site/research/vendor/`). Social icons: Simple Icons (CC0). Province borders: BPS via
geoBoundaries. Batik: Danny's ceplok bintang tile, recoloured.
