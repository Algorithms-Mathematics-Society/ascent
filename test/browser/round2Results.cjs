// Public reads against a local production server, with mocked failure responses.
require('tsx/cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const { parseCsv } = require('../../src/lib/resultsStandings.ts');
const { ROUND2_CERTIFICATE_VERIFICATIONS: certificates } = require('../../src/content/round2CertificateVerifications.ts');
const rows = parseCsv(readFileSync('leaderboard/standings-ams-ascent-round-2-individual.csv', 'utf8')).slice(1);
const base = process.env.RESULTS_BASE_URL || 'http://127.0.0.1:3100';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Use an isolated local server');
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const input = () => page.getByLabel('AMS Access username', { exact: true });
  async function reveal(index) {
    await input().fill(`  ${rows[index][2].toUpperCase()}  `);
    await page.getByRole('button', { name: 'Reveal my result', exact: true }).click();
    await page.locator('#individual-result-title').waitFor();
    assert.equal(await page.locator('#individual-result-title').evaluate(el => el === document.activeElement), true);
    const card = page.locator('[data-r2-card]');
    assert.match(await card.innerText(), new RegExp(`#${index + 1}\\b`));
    assert.equal(await card.getByText('Through to the finals · 20 December', { exact: true }).count(), index < 30 ? 1 : 0);
    assert.doesNotMatch(await card.innerText(), /of 84|of 97|Checks|Score/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  }
  async function reset() {
    await page.getByRole('button', { name: 'Check another username', exact: true }).click();
    await input().waitFor();
  }
  try {
    await page.goto(`${base}/results/round-2`);
    for (const index of [0, 29, 30, rows.length - 1]) { await reveal(index); await reset(); }
    console.log('PASS: Round 2 published ranks, normalized usernames, 30/31 finalist boundary, heading focus and hidden field size');
    await reveal(0);
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download result card', exact: true }).click();
    assert.match((await downloaded).suggestedFilename(), /rank-1\.png$/);
    await reset();
    await page.route('**/api/results/round-2', route => route.fulfill({ json: { result: { username: rows[0][2], rank: 1, finalist: true, teamStanding: null } } }));
    await input().fill(rows[30][2]);
    await page.getByRole('button', { name: 'Reveal my result', exact: true }).click();
    await page.locator('#r2-error').waitFor();
    assert.equal(await page.locator('[data-r2-card]').count(), 0);
    await page.unroute('**/api/results/round-2');
    await reveal(30); await reset();
    console.log('PASS: Round 2 PNG download, identity mismatch rejected and retry recovered');
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await reveal(29); await reset();
    }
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
