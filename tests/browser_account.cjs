/* Проверка форм в настоящем Chromium. Django заменён тестовыми ответами, файлы вымышленные. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
let browser;
before(async () => {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {})
  });
});
after(async () => { if (browser) await browser.close(); });
const ownerPayload = () => ({ is_owner: false, status: 'none', parking: 'other', addr: '', place: '', documents: [] });
const profile = owner => ({ id: 7, name: 'Анна', surname: 'Тест', patronymic: '', phone: '+375290000000', email: 'test@example.test', passport_set: false, owner });
const spots = {
  type: 'FeatureCollection', dataset: 'canonical-v1',
  zones: [{ id: 'zone-test', name: 'Зона 1', display_number: 1, display_order: 1, street_id: 'street-test', street_name: 'Тестовая улица', appearance: {} }],
  features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[27.66, 53.95], [27.66005, 53.95], [27.66005, 53.95003], [27.66, 53.95003], [27.66, 53.95]]] }, properties: { id: 'spot-test', code: 'spot-test', zone: 'zone-test', block: '', display_number: 1, display_order: 1, row_id: 'row-test', appearance: {}, is_occupied: false, updated_at: null, usual_free_percent: null } }]
};
async function open(t, { loggedIn = false, pathname = '/register', rejectUpload = false } = {}) {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage(), errors = [], requests = [];
  let owner = ownerPayload(), docId = 0;
  page.on('pageerror', err => errors.push(err.message));
  let html = fs.readFileSync(path.join(root, 'frontend/templates/mesto_prototype.html'), 'utf8')
    .replace('{% load static %}', '').replace(/<link\b[^>]*>/g, '')
    .replace(/{% static '([^']+)' %}/g, '/static/$1')
    .replace(/<script src="\/static\/vendor\/leaflet\/leaflet.js"><\/script>/, '');
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname !== 'mesto.test') return route.abort();
    const p = url.pathname;
    if (p.startsWith('/static/js/')) {
      const file = path.resolve(root, '.' + p);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: fs.readFileSync(file) });
    }
    if (!p.startsWith('/api/')) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    requests.push({ url: p, method: req.method(), body: req.postData() });
    const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (p === '/api/spots/') return json(spots);
    if (p === '/api/me/') return loggedIn ? json(profile(owner)) : json({ error: 'Войдите' }, 401);
    if (p === '/api/auth/register/' || p === '/api/auth/login/') { loggedIn = true; return json(profile(owner)); }
    if (p === '/api/auth/logout/') { loggedIn = false; return json({ ok: true }); }
    if (p === '/api/me/owner/') {
      if (req.method() === 'PUT') Object.assign(owner, req.postDataJSON());
      return json(owner);
    }
    if (p === '/api/me/owner/documents/') {
      if (rejectUpload) return json({ error: 'Тестовый отказ загрузки' }, 400);
      const body = req.postData(), kind = /name="kind"\r\n\r\n([^\r]+)/.exec(body)?.[1];
      const name = /filename="([^"]+)"/.exec(body)?.[1];
      const doc = { id: ++docId, kind, name, size: 4 };
      owner.documents = owner.documents.filter(d => d.kind !== kind).concat(doc);
      return json(doc);
    }
    if (/\/documents\/\d+\/$/.test(p)) {
      const id = Number(p.split('/').at(-2)); owner.documents = owner.documents.filter(d => d.id !== id); return json({ ok: true });
    }
    if (p === '/api/me/owner/submit/') { owner.status = 'pending'; owner.submitted_at = '26.11 12:00'; return json(owner); }
    return json({ error: 'Неожиданный тестовый адрес: ' + p }, 404);
  });
  await page.goto('http://mesto.test' + pathname);
  await page.waitForFunction(() => ROUTER.ready && SPOT_DATA.status === 'ready');
  return { page, errors, requests };
}
async function signupFields(page) {
  for (const [id, value] of Object.entries({ 'ac-n': 'Анна', 'ac-s': 'Тест', 'ac-p': '+375290000000', 'ac-e': 'test@example.test', 'ac-w': 'test-password' })) await page.locator('#' + id).fill(value);
  await page.locator('[data-cons="signup"][data-ck="terms"]').check();
  await page.locator('[data-cons="signup"][data-ck="privacy"]').check();
}
const fakeFile = name => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('test') });

test('Браузер: вход, вкладки аккаунта и аренды, выход, регистрация', async t => {
  const { page, errors, requests } = await open(t, { pathname: '/login' });
  await page.locator('#lg-e').fill('test@example.test'); await page.locator('#lg-w').fill('test-password');
  await page.locator('[data-a="login"]').click(); await page.waitForFunction(() => state.user?.id === 7);
  assert.equal(new URL(page.url()).pathname, '/account');
  await page.locator('[data-a="tab"][data-v="rent"]').click();
  await page.locator('[data-a="tab"][data-v="account"]').click();
  await page.locator('[data-a="logout"]').click(); await page.waitForFunction(() => state.user === null);
  await page.locator('[data-a="authmode"][data-v="new"]').click(); await signupFields(page);
  await page.locator('[data-a="signup"]').click(); await page.waitForFunction(() => state.user?.id === 7);
  assert.ok(requests.some(r => r.url === '/api/auth/register/'));
  assert.deepEqual(errors, []);
});

test('Браузер: регистрация владельца, два файла и отправка на проверку', async t => {
  const { page, errors, requests } = await open(t);
  await signupFields(page); await page.locator('[data-own="on"]').check();
  await page.locator('#own-pk').selectOption('other'); await page.locator('#own-pl').fill('1'); await page.locator('#own-ad').fill('Тестовая улица, 1');
  await page.locator('[data-own-file="title"]').setInputFiles(fakeFile('title.pdf'));
  await page.locator('[data-own-file="tp"]').setInputFiles(fakeFile('plan.pdf'));
  assert.equal(requests.filter(r => r.url.endsWith('documents/')).length, 0);
  await page.locator('[data-a="signup"]').click();
  await page.waitForFunction(() => state.user?.owner?.docs.length === 2 && state.user.owner.docs.every(d => d.sid));
  assert.equal(await page.locator('#own-pl').isDisabled(), true);
  assert.match(await page.locator('#own').innerText(), /На проверке/);
  assert.deepEqual(requests.filter(r => r.url.startsWith('/api/me/owner')).map(r => r.method + ' ' + r.url), [
    'PUT /api/me/owner/', 'POST /api/me/owner/documents/', 'POST /api/me/owner/documents/', 'POST /api/me/owner/submit/'
  ]);
  assert.deepEqual(errors, []);
});

test('Браузер: отказ загрузки убирает файл и показывает сообщение', async t => {
  const { page, errors } = await open(t, { loggedIn: true, pathname: '/account', rejectUpload: true });
  await page.waitForFunction(() => state.user?.id === 7); await page.locator('[data-own="on"]').check();
  await page.locator('[data-own-file="title"]').setInputFiles(fakeFile('title.pdf'));
  await page.waitForFunction(() => document.getElementById('toast').textContent === 'Тестовый отказ загрузки');
  assert.equal(await page.evaluate(() => state.user.owner.docs.length), 0);
  assert.equal(await page.locator('[data-oa="rm"]').count(), 0);
  assert.deepEqual(errors, []);
});

test('Браузер: ручное изменение номера, удаление документа, экранирование аккаунта', async t => {
  const { page, errors, requests } = await open(t, { loggedIn: true, pathname: '/account' });
  await page.waitForFunction(() => state.user?.id === 7); await page.locator('[data-own="on"]').check();
  await page.locator('#own-pk').selectOption('street-test'); await page.locator('#own-pl').fill('2');
  assert.match(await page.locator('#own-err').innerText(), /нет места №2/);
  await page.locator('#own-pl').fill('1'); assert.equal(await page.locator('#own-err').isHidden(), true);
  await page.locator('[data-own-file="title"]').setInputFiles(fakeFile('title.pdf'));
  await page.waitForFunction(() => state.user.owner.docs[0]?.sid);
  const removed = page.waitForResponse(r => r.request().method() === 'DELETE');
  await page.locator('[data-oa="rm"]').click();
  await removed;
  await page.waitForFunction(() => state.user.owner.docs.length === 0);
  await page.evaluate(() => { state.gate = '<img src=x onerror="window.unwanted=true">'; render(); });
  assert.equal(await page.locator('#main img').count(), 0);
  assert.ok(requests.some(r => r.method === 'DELETE'));
  assert.deepEqual(errors, []);
});
