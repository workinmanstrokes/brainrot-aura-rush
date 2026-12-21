// Runs the game the way the Android app does, with Capacitor's AdMob plugin stubbed: ads are limited to Teen, no ad is ever
// requested when Google's consent check fails or is refused, and the privacy policy link opens the live page.
// Run: node tests/native-ads.mjs   (starts its own server; PW=<playwright index.mjs> CHROME=<chrome> optional)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PW || 'playwright-core');
const POLICY = 'https://workinmanstrokes.github.io/test-builds/privacy/brainrot-aura-rush.html';
const openPolicy = async p => { /* on the title screen */ };   // gets the policy link on screen
const LINK = '#privacyLink';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (/[\\/]$/.test(f)) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });
await new Promise(ok => srv.listen(0, ok));
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
let failed = 0; const check = (name, good, info) => { if (!good) failed++; console.log((good ? 'ok - ' : 'FAIL - ') + name + (good ? '' : ' ' + JSON.stringify(info))); };
function native(consent) {
  const T = window.__t = { calls: [], init: null };
  const info = { status: consent === 'refused' ? 'REQUIRED' : 'NOT_REQUIRED', isConsentFormAvailable: true, canRequestAds: consent !== 'refused', privacyOptionsRequirementStatus: 'NOT_REQUIRED' };
  const fn = (n, v) => async o => { T.calls.push(n); if (n === 'initialize') T.init = o; if (n === 'requestConsentInfo' && consent === 'fails') throw new Error('offline'); return v; };
  const AdMob = { addListener: async () => ({ remove() {} }) };
  for (const n of ['initialize', 'showPrivacyOptionsForm', 'prepareRewardVideoAd', 'showRewardVideoAd']) AdMob[n] = fn(n, {});
  for (const n of ['requestConsentInfo', 'showConsentForm']) AdMob[n] = fn(n, info);
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { AdMob } };
}
async function open(consent) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.route(u => u.hostname !== 'localhost', r => r.fulfill({ status: 204, body: '' }));
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.addInitScript(native, consent); await p.goto(`http://localhost:${srv.address().port}/`);
  await p.waitForFunction(() => window.__t.calls.includes('requestConsentInfo'), null, { timeout: 10000 }); await p.waitForTimeout(700); return p;
}
{ const p = await open('ok'), t = await p.evaluate(() => window.__t);
  check('a rewarded ad loads once consent allows it', t.calls.includes('prepareRewardVideoAd'), t.calls);
  check('ads are limited to Teen', t.init?.maxAdContentRating === 'Teen', t.init);
  await openPolicy(p); const a = p.locator(LINK).first();
  check('the privacy policy link opens the live page', await a.isVisible() && await a.getAttribute('href') === POLICY && await a.getAttribute('target') === '_blank', LINK);
  check('no page errors', p.errs.length === 0, p.errs); }
for (const mode of ['fails', 'refused']) { const p = await open(mode), c = await p.evaluate(() => window.__t.calls);
  check(`consent ${mode}: no ad is requested and the game loads without errors`, !c.some(x => /RewardVideoAd/.test(x)) && p.errs.length === 0, { c, errs: p.errs }); }
await b.close(); srv.close();
console.log(failed ? `${failed} native ad checks FAILED` : 'native ad checks passed'); process.exit(failed ? 1 : 0);
