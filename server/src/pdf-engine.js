// DealCraft — ResolvePack PDF engine signal (Claude review 4, item 2).
// A Bangla ResolvePack needs Chromium: puppeteer renders the HTML and
// the Bangla conjuncts survive. The PDFKit fallback renders the same
// content but its Bengali font cannot shape conjuncts — the PDF looks
// garbled while still returning HTTP 200, so nobody is warned.
// This module holds one cached answer per process: 'unknown' until the
// engine is probed, then 'chromium' or 'pdfkit'. The probe launches a
// headless browser and closes it again (1–3s, lazy, once per process).
// /api/config serves the cached value and kicks the probe off on its
// first read; the ResolvePack route also updates it from each real
// render, so the signal stays accurate without a separate probe run.
let pdfEngine = 'unknown';
let probePromise = null;

function getPdfEngine() { return pdfEngine; }

function setPdfEngine(v) {
  if (v === 'chromium' || v === 'pdfkit') pdfEngine = v;
}

function probePdfEngine() {
  if (probePromise) return probePromise;
  probePromise = (async () => {
    try {
      const puppeteer = require('puppeteer');
      const browser = await puppeteer.launch({
        executablePath: await puppeteer.executablePath(),
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      });
      await browser.close();
      pdfEngine = 'chromium';
    } catch (_e) {
      pdfEngine = 'pdfkit';
    }
    return pdfEngine;
  })();
  return probePromise;
}

module.exports = { getPdfEngine, setPdfEngine, probePdfEngine };
