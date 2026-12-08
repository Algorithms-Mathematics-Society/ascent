// Public reads against a local production server, with mocked failure responses.
require('tsx/cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { ROUND2_CERTIFICATE_VERIFICATIONS: certificates } = require('../../src/content/round2CertificateVerifications.ts');
const base = process.env.RESULTS_BASE_URL || 'http://127.0.0.1:3100';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Use an isolated local server');
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  try {
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${base}/results/round-2#your-result`);
      const portal = page.getByRole('link', { name: 'View my result and certificate', exact: true });
      await portal.waitFor();
      assert.equal(await portal.getAttribute('href'), '/certificate');
      assert.equal(await page.locator('#r2-username, [data-r2-card]').count(), 0);
      assert.doesNotMatch(await page.locator('main').innerText(), /five teams go through|Through to the finale|Considered for individual selection/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    }
    const retired = await page.request.post(`${base}/api/results/round-2`, { data: { username: 'any-username' } });
    assert.equal(retired.status(), 410);
    assert.equal((await retired.json()).url, '/certificate');
    console.log('PASS: All viewports route individual results to authenticated portal; obsolete public ranking endpoint retired');
    for (const tier of ['finalist', 'round2']) {
      const certificate = certificates.find(item => item.tier === tier);
      await page.goto(`${base}/v/${certificate.code}`);
      await page.getByRole('heading', { name: 'This certificate is verified.', exact: true }).waitFor();
      const article = page.locator('article');
      assert.match(await article.innerText(), new RegExp(certificate.code));
      assert.equal((await article.innerText()).includes('Round 2 rank No.'), tier === 'finalist');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    }
    await page.goto(`${base}/v/ZZZZ-ZZZZ`);
    await page.getByRole('heading', { name: 'We could not verify this code.', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: Round 2 mobile layouts, both certificate verification tiers, unknown verification code and no browser errors');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
