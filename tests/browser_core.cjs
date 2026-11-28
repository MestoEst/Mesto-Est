/* Проверяет ядро с настоящими скриптами приложения и тестовыми ответами Django. */
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const { open: openApp } = require('./helpers/browser_app.cjs');
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
});
after(async () => { if (browser) await browser.close(); });
async function open(t, options) {
  const h = await openApp(browser, t, options);
  t.after(() => assert.deepEqual(h.errors, []));
  return h.page;
}

test('Гость по прямой ссылке /offer попадает на вход, вкладка «Сдать» скрыта', async t => {
  const page = await open(t, { pathname: '/offer?map=flat' });
  assert.equal(new URL(page.url()).pathname, '/login'); assert.equal(new URL(page.url()).search, '?map=flat');
  assert.equal(await page.locator('#nav [data-v="offer"]').count(), 0);
  assert.match(await page.title(), /^Вход/); assert.match(await page.locator('#main').innerText(), /Чтобы сдать место, войдите/);
});

test('Авторизованный пользователь остаётся на /offer и видит форму публикации', async t => {
  const page = await open(t, { pathname: '/offer', loggedIn: true });
  assert.equal(new URL(page.url()).pathname, '/offer'); assert.equal(await page.locator('#nav [data-v="offer"]').count(), 1);
  assert.match(await page.title(), /^Сдать место/);
});

test('История браузера возвращает вкладки без добавления лишних записей', async t => {
  const page = await open(t, { pathname: '/map' });
  await page.locator('#nav [data-v="rent"]').click();
  await page.locator('#nav [data-v="account"]').click();
  const count = await page.evaluate(() => history.length);
  await page.goBack(); await page.waitForFunction(() => state.tab === 'rent');
  assert.equal(new URL(page.url()).pathname, '/rent');
  assert.equal(await page.locator('#nav [data-v="rent"]').getAttribute('aria-selected'), 'true');
  await page.goBack(); await page.waitForFunction(() => state.tab === 'map');
  await page.goForward(); await page.waitForFunction(() => state.tab === 'rent');
  assert.equal(await page.evaluate(() => history.length), count);
});

test('Переключение вход/регистрация заменяет URL в пределах вкладки', async t => {
  const page = await open(t, { pathname: '/login?map=flat' });
  const count = await page.evaluate(() => history.length);
  await page.locator('[data-a="authmode"][data-v="new"]').click();
  assert.equal(new URL(page.url()).pathname, '/register');
  await page.locator('[data-a="authmode"][data-v="login"]').click();
  assert.equal(new URL(page.url()).pathname, '/login'); assert.equal(new URL(page.url()).search, '?map=flat');
  assert.equal(await page.evaluate(() => history.length), count);
});

test('Hash-маршруты сохраняют адрес оболочки, параметры и историю', async t => {
  const page = await open(t, { pathname: '/frontend/index.html?map=flat#/login', router: 'hash' });
  assert.equal(await page.locator('#lg-e').count(), 1);
  await page.locator('#nav [data-v="rent"]').click();
  assert.equal(new URL(page.url()).hash, '#/rent'); assert.equal(new URL(page.url()).pathname, '/frontend/index.html');
  assert.equal(new URL(page.url()).search, '?map=flat');
  await page.goBack(); await page.waitForFunction(() => state.tab === 'account');
  assert.equal(new URL(page.url()).hash, '#/login');
});

test('При router:false переключение вкладок не меняет URL', async t => {
  const page = await open(t, { pathname: '/map?mode=test', router: false });
  const url = page.url(); await page.locator('#nav [data-v="account"]').click();
  assert.equal(page.url(), url); assert.equal(await page.evaluate(() => state.tab), 'account');
});

test('Прямая ссылка на документ отображает документ и заголовок', async t => {
  const page = await open(t, { pathname: '/docs/privacy' });
  assert.match(await page.title(), /^Политика данных/); assert.match(await page.locator('h1').innerText(), /Политика данных/);
  await page.locator('[data-a="docback"]').click();
  assert.equal(await page.evaluate(() => state.tab), 'account');
});

for (const pathname of ['/docs/missing', '/docs/constructor']) test('Неизвестный документ безопасно открывает карту: ' + pathname, async t => {
  const page = await open(t, { pathname });
  assert.equal(await page.evaluate(() => state.tab), 'map'); assert.equal(new URL(page.url()).pathname, '/map');
});

test('Тема обновляет состояние, HTML-атрибут и выбранную кнопку', async t => {
  const page = await open(t, { pathname: '/login' });
  await page.locator('[data-a="theme"][data-v="dark"]').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.equal(await page.locator('[data-a="theme"][data-v="dark"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-a="theme"][data-v="light"]').click(); assert.equal(await page.evaluate(() => state.theme), 'light');
});

test('Модальное окно получает фокус и закрывается по Escape и фону', async t => {
  const page = await open(t, { pathname: '/login' });
  await page.locator('[data-a="doc"][data-v="terms"]').click();
  assert.equal(await page.locator('#modal').isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.closest('#msheet') !== null), true);
  await page.keyboard.press('Escape'); assert.equal(await page.locator('#modal').isHidden(), true);
  await page.locator('[data-a="doc"][data-v="privacy"]').click();
  await page.locator('#modal').dispatchEvent('click'); assert.equal(await page.locator('#modal').isHidden(), true);
});

test('Делегирование событий: вложенный SVG, disabled, поля ввода и неизвестные действия', async t => {
  const page = await open(t, { pathname: '/login' });
  const result = await page.evaluate(() => {
    const received = [];
    act('probe', (value, target) => received.push(['click', value, target.tagName]));
    onInput('probe-input', value => received.push(['input', value]));
    onChange('probe-check', target => received.push(['change', target.checked]));
    const box = document.createElement('div'); box.innerHTML = '<button data-a="probe" data-v="yes"><svg><path></path></svg></button><button disabled data-a="probe">Off</button><input id="probe-input"><input type="checkbox" id="probe-check"><button data-a="constructor">Unknown</button>';
    document.body.append(box);
    box.querySelector('path').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    box.querySelector('[disabled]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    box.querySelector('[data-a="constructor"]').click();
    const input = box.querySelector('#probe-input'); input.value = '12,5'; input.dispatchEvent(new Event('input', { bubbles: true }));
    const check = box.querySelector('#probe-check'); check.checked = true; check.dispatchEvent(new Event('change', { bubbles: true }));
    box.remove(); return received;
  });
  assert.deepEqual(result, [['click', 'yes', 'BUTTON'], ['input', '12,5'], ['change', true]]);
});

test('Клавиатурный выбор зоны и текущее количество мест работают после загрузки', async t => {
  const page = await open(t, { pathname: '/map' });
  const values = await page.evaluate(() => {
    const button = document.createElement('button'); button.className = 'zone'; button.setAttribute('data-v', ZS[0].id); document.body.append(button);
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); button.remove();
    return { selected: state.sel, spot: ZS[0].bays[0].id, free: freeEst(ZS[0]), percent: pct(ZS[0]) };
  });
  assert.deepEqual(values, { selected: 'zone-test', spot: 'spot-test', free: 1, percent: 100 });
});
