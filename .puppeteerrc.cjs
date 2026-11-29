// Puppeteer cache inside the project (Claude review 4, item 2).
// Puppeteer downloads its Chromium at `npm ci` time. By default it
// goes into ~/.cache/puppeteer — on Render's native Node service that
// home cache is not reliably available at runtime, so the ResolvePack
// PDF silently falls back to PDFKit, which renders Bangla conjuncts
// incorrectly (and still returns HTTP 200, so nobody is warned).
// With cacheDirectory inside the project, `npm ci` downloads Chrome
// where the server can always launch it, and PUPPETEER_CACHE_DIR in
// render.yaml points at the same dir. The .cache/ directory is
// gitignored — the binary is never committed.
const path = require('node:path');
module.exports = {
  cacheDirectory: path.join(__dirname, '.cache', 'puppeteer'),
};
