/* Browser regression for the embedded shell (mocked API, not an actual iPhone). */
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const { open } = require('./helpers/browser_app.cjs');
let browser;
before(async () => { browser = await chromium.launch({ headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) }); });
after(async () => { if (browser) await browser.close(); });

test('embedded shell hides legacy menu, preserves mobile query through login and logout', async t => {
  const { page, errors } = await open(browser, t, { pathname: '/login?mobile=1', styles: true });
  assert.equal(await page.locator('body').getAttribute('data-mobile-shell'), '1');
  assert.equal(await page.locator('#nav').count(), 1);
  assert.equal(await page.locator('#nav').isVisible(), false);
  await page.locator('#lg-e').fill('test@example.test');
  await page.locator('#lg-w').fill('test-password');
  await page.locator('[data-a="login"]').click();
  await page.waitForFunction(() => state.user?.id === 7);
  assert.equal(new URL(page.url()).pathname, '/account');
  assert.equal(new URL(page.url()).searchParams.get('mobile'), '1');
  await page.locator('[data-a="logout"]').click();
  await page.waitForFunction(() => state.user === null);
  assert.equal(new URL(page.url()).searchParams.get('mobile'), '1');
  assert.equal(await page.locator('#nav').isVisible(), false);
  assert.deepEqual(errors, []);
});
test('ordinary browser keeps the existing navigation visible', async t => {
  const { page } = await open(browser, t, { pathname: '/login', styles: true });
  assert.equal(await page.locator('body').getAttribute('data-mobile-shell'), null);
  assert.equal(await page.locator('#nav').isVisible(), true);
});
