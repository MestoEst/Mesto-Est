/* Проверка форм в настоящем Chromium. Django заменён тестовыми ответами, файлы вымышленные. */
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
let browser;
before(async () => {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {})
  });
});
after(async () => { if (browser) await browser.close(); });
const { open: openApp } = require('./helpers/browser_app.cjs');
const open = (t, options) => openApp(browser, t, options);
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
  await page.waitForFunction(() => state.user?.owner?.status === 'pending' && state.user.owner.docs.length === 2 && state.user.owner.docs.every(d => d.sid));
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

test('Ошибка регистрации сохраняет поля и согласия, пароль очищается', async t => {
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  const { page, errors, requests } = await open(t, {
    apiHandler: p => p === '/api/auth/register/' ? response : undefined
  });
  await signupFields(page);
  const consent = page.locator('[data-cons="signup"][data-ck="privacy"]');
  await consent.uncheck();
  await page.locator('[data-a="signup"]').click();
  assert.equal(requests.filter(r => r.url === '/api/auth/register/').length, 0);
  await consent.check();
  const sent = page.waitForRequest(request => new URL(request.url()).pathname === '/api/auth/register/');
  await page.locator('[data-a="signup"]').click();
  await sent;
  assert.equal(await page.locator('[data-a="signup"]').isDisabled(), true);
  await page.locator('[data-a="signup"]').evaluate(button => button.click());
  finish({ status: 409, body: { error: 'Такая почта уже зарегистрирована' } });
  await page.waitForFunction(() => !document.querySelector('[data-a="signup"]').disabled);
  assert.equal(await page.locator('#ac-e').inputValue(), 'test@example.test');
  assert.equal(await page.locator('#ac-n').inputValue(), 'Анна');
  assert.equal(await page.locator('#ac-w').inputValue(), '');
  assert.equal(await page.locator('[data-cons="signup"][data-ck="privacy"]').isChecked(), true);
  assert.equal(await page.evaluate(() => state.user), null);
  assert.equal(requests.filter(r => r.url === '/api/auth/register/').length, 1);
  assert.deepEqual(errors, []);
});

test('Мобильный кабинет обновляет результат проверки, демо-кнопки не подтверждают владельца', async t => {
  let status = 'pending';
  const reason = 'На тестовом документе не указан номер места';
  const owner = () => ({
    is_owner: true, status, parking: 'street-test', place: '1', spot_id: 'spot-test', documents: [],
    reject_reason: status === 'rejected' ? reason : ''
  });
  const { page, errors } = await open(t, {
    loggedIn: true, pathname: '/account?mobile=1&demo=1', ownerFields: owner(),
    apiHandler: p => p === '/api/me/owner/' ? { body: owner() } : undefined
  });
  assert.equal(await page.locator('[data-oa="ok"]').count(), 0);
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.setAttribute('data-oa', 'ok');
    document.body.append(button);
    button.click();
    button.remove();
  });
  assert.equal(await page.evaluate(() => state.user.owner.status), 'pending');
  await page.locator('#nav [data-v="rent"]').evaluate(button => button.click());
  status = 'verified';
  await page.locator('#nav [data-v="account"]').evaluate(button => button.click());
  await page.waitForFunction(() => state.user.owner.status === 'verified');
  assert.match(await page.locator('#own').innerText(), /Подтверждено/);
  await page.locator('#nav [data-v="rent"]').evaluate(button => button.click());
  status = 'rejected';
  await page.locator('#nav [data-v="account"]').evaluate(button => button.click());
  await page.waitForFunction(() => state.user.owner.status === 'rejected');
  assert.ok((await page.locator('#own').innerText()).includes(reason));
  assert.deepEqual(errors, []);
});
