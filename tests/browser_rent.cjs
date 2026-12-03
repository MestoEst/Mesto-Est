/* Аренда и публикация в Chromium; API и паспортный профиль — только тестовые. */
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const { open: openApp } = require('./helpers/browser_app.cjs');
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
});
after(async () => { if (browser) await browser.close(); });
const passport = { passport_set: true, pid_masked: '301••••••PB1', passport_masked: 'MP•••67' };
const owner = { is_owner: true, status: 'verified', parking: 'street-test', place: '1' };
const listing = extra => ({ id: 9, title: 'Тестовое место', spot_id: 'spot-test', zone: 'zone-test', owner: 'Тестовый владелец', hour_price: '3.50', day_price: '15', month_price: '180', when_text: 'Каждый день', avail: ['today'], ...extra });
const booking = extra => ({ id: 8, listing: 9, fmt: 'hour', qty: 1, qty_text: '1 ч', when_text: 'Сегодня', total: 3.5, status: 'request', ...extra });
async function open(t, options) {
  const h = await openApp(browser, t, options); t.after(() => assert.deepEqual(h.errors, [])); return h;
}
async function consent(page, context) {
  const boxes = page.locator('[data-cons="' + context + '"]');
  for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).check();
}
async function sign(page) {
  await page.locator('#sig').scrollIntoViewIfNeeded();
  const rect = await page.locator('#sig').boundingBox();
  assert.ok(rect); await page.mouse.move(rect.x + 20, rect.y + 20); await page.mouse.down();
  await page.mouse.move(rect.x + 80, rect.y + 50, { steps: 8 }); await page.mouse.up();
  await page.waitForFunction(() => bk.sig.startsWith('data:image/png;base64,'));
}
async function openRent(t, options = {}) {
  const custom = options.apiHandler;
  const h = await open(t, { loggedIn: true, pathname: '/rent', userFields: passport, ...options,
    flags: { listings: true, contracts: false, ...options.flags },
    apiHandler: async (p, req) => {
      const result = custom ? await custom(p, req) : undefined;
      if (result !== undefined) return result;
      if (p === '/api/listings/') return { body: [listing()] };
    }
  });
  await h.page.waitForFunction(() => DISTRICT.listings.length > 0); return h;
}

test('Форма публикации: постоянный ID, тариф, даты, предпросмотр и своё объявление', async t => {
  const { page } = await open(t, { loggedIn: true, pathname: '/offer', userFields: passport, ownerFields: owner });
  await page.locator('.day:not([disabled])').first().click();
  await page.locator('#of-hp').fill('3,50'); assert.match(await page.locator('#prev').innerText(), /3,50/);
  await consent(page, 'publish'); await page.locator('[data-a="publish"]').click();
  await page.waitForFunction(() => state.mine.length === 1 && state.tab === 'rent');
  const saved = await page.evaluate(() => ({ id: state.mine[0].spotId, hour: state.mine[0].hour, when: state.mine[0].whenText }));
  assert.equal(saved.id, 'spot-test'); assert.equal(saved.hour, 3.5); assert.ok(saved.when.includes('весь день'));
  assert.equal(await page.locator('.l-card').count(), 1);
});

test('Публикация: неверная почасовая цена блокирует создание, бесплатный формат работает', async t => {
  const { page } = await open(t, { loggedIn: true, pathname: '/offer', userFields: passport, ownerFields: owner });
  await page.locator('.day:not([disabled])').first().click(); await page.locator('#of-hp').fill('26'); await consent(page, 'publish');
  await page.locator('[data-a="publish"]').click(); assert.equal(await page.evaluate(() => state.mine.length), 0);
  assert.match(await page.locator('#toast').innerText(), /от 1 до 25/);
  await page.locator('[data-a="fmt"][data-v="free"]').click();
  await page.locator('[data-a="publish"]').click(); await page.waitForFunction(() => state.mine.length === 1);
  assert.equal(await page.evaluate(() => state.mine[0].free), true);
});

test('Публикация через тестовое API: отказ убирает временную карточку', async t => {
  const { page, requests } = await open(t, { loggedIn: true, pathname: '/offer', userFields: passport, ownerFields: owner, flags: { listings: true },
    apiHandler: (p, req) => p === '/api/listings/' ? req.method() === 'GET' ? { body: [] } : { status: 400, body: { error: 'Место уже сдано' } } : undefined
  });
  await page.locator('.day:not([disabled])').first().click(); await consent(page, 'publish'); await page.locator('[data-a="publish"]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent === 'Место уже сдано');
  assert.equal(await page.evaluate(() => state.mine.length), 0);
  const sent = requests.find(r => r.method === 'POST' && r.url === '/api/listings/'); assert.equal(JSON.parse(sent.body).spot_id, 'spot-test');
});

test('Бронирование: тарифы и количество, подпись, очистка, возврат из документа и отправка', async t => {
  const { page } = await openRent(t);
  await page.locator('[data-a="book"]').click(); await page.locator('[data-a="bf"][data-v="day"]').click();
  await page.locator('[data-a="bq"][data-v="1"]').click(); assert.match(await page.locator('.sum').innerText(), /30 Br/);
  await sign(page); const first = await page.evaluate(() => bk.sig);
  await page.locator('[data-a="sigclear"]').click(); assert.equal(await page.evaluate(() => bk.sig), '');
  await sign(page); await page.locator('#msheet [data-a="doc"][data-v="contract"]').first().click();
  await page.locator('[data-a="docclose"]').click(); assert.match(await page.locator('.sigrow').innerText(), /Подпись есть/);
  assert.ok(first.length > 30); await consent(page, 'book'); await page.locator('[data-a="send"]').click();
  assert.equal(await page.locator('#modal').isHidden(), true);
  const b = await page.evaluate(() => state.bookings[0]); assert.equal(b.fmt, 'day'); assert.equal(b.qty, 2); assert.equal(b.total, 30); assert.match(b.sig, /^data:image\/png;base64,/);
});

test('При включённом bookings ответ API сохраняет подпись и серверный ID', async t => {
  const { page, requests } = await openRent(t, { flags: { bookings: true }, apiHandler: (p, req) => p === '/api/bookings/' ? { body: req.method() === 'GET' ? { mine: [], incoming: [] } : booking() } : undefined });
  await page.locator('[data-a="book"]').click(); await sign(page); await consent(page, 'book'); await page.locator('[data-a="send"]').click();
  await page.waitForFunction(() => state.bookings[0]?.id === '8');
  assert.match(await page.evaluate(() => state.bookings[0].sig), /^data:image\/png;base64,/);
  assert.equal(JSON.parse(requests.find(r => r.url === '/api/bookings/' && r.method === 'POST').body).listing, '9');
});

test('Отказ API бронирования убирает временную бронь и показывает ошибку', async t => {
  const { page } = await openRent(t, { flags: { bookings: true }, apiHandler: (p, req) => p === '/api/bookings/' ? req.method() === 'GET' ? { body: { mine: [], incoming: [] } } : { status: 400, body: { error: 'Время недоступно' } } : undefined });
  await page.locator('[data-a="book"]').click(); await sign(page); await consent(page, 'book'); await page.locator('[data-a="send"]').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent === 'Время недоступно'); assert.equal(await page.evaluate(() => state.bookings.length), 0);
});

test('Отсутствующий паспорт отправляет к аккаунту, не открывая окно подписи', async t => {
  const { page } = await openRent(t, { userFields: {} }); await page.locator('[data-a="book"]').click();
  assert.equal(await page.evaluate(() => state.tab), 'account'); assert.equal(await page.locator('#sig').count(), 0); assert.equal(await page.locator('#pp-i').count(), 1);
});

test('Исчезнувшее объявление в существующей брони не ломает аренду и аккаунт', async t => {
  const { page } = await openRent(t, { flags: { bookings: true }, apiHandler: p => p === '/api/bookings/' ? { body: { mine: [booking({ listing: 'missing', status: 'confirmed' })], incoming: [] } } : undefined });
  await page.waitForFunction(() => state.bookings.length === 1); assert.match(await page.locator('#main').innerText(), /Объявление недоступно/);
  await page.locator('#nav [data-v="account"]').click(); await page.locator('[data-a="agree"]').click();
  assert.equal(await page.locator('#msheet a').getAttribute('href'), '/bookings/8/agreement/');
});

test('Входящий запрос подтверждается в аккаунте через тестовое API', async t => {
  const { page } = await openRent(t, { flags: { bookings: true }, apiHandler: p => {
    if(p === '/api/bookings/') return { body: { mine: [], incoming: [booking()] } };
    if(p === '/api/bookings/8/answer/') return { body: booking({ status: 'confirmed', accepted_at: 'server' }) };
  } });
  await page.waitForFunction(() => state.incoming?.length === 1); await page.locator('#nav [data-v="account"]').click();
  await page.locator('[data-a="ans"][data-v="ok:8"]').click(); await page.waitForFunction(() => state.incoming[0].acceptedAt === 'server');
  assert.equal(await page.locator('[data-a="ans"]').count(), 0);
  assert.equal(await page.getByRole('link', {name:'Договор № 8'}).getAttribute('href'), '/bookings/8/agreement/');
});
