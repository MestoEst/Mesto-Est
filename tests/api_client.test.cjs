const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../static/js/api/client.js'), 'utf8');

function setup(config, reply = {}) {
  const calls = [], messages = [], warnings = [], listeners = new Map();
  const counters = { map: 0, render: 0 };
  const state = { tab: 'map', edit: false };
  const context = vm.createContext({
    window: { MESTO_CONFIG: config, console: {} },
    document: {
      cookie: 'sessionid=test; csrftoken=token%20value',
      addEventListener: (name, callback) => listeners.set(name, callback)
    },
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (reply.networkError) throw new Error('Network failure');
      return {
        ok: (reply.status ?? 200) < 400,
        status: reply.status ?? 200,
        text: async () => reply.text ?? '{"ok":true}'
      };
    },
    console: { warn: (...args) => warnings.push(args) },
    toast: text => messages.push(text),
    refreshMap: () => counters.map++,
    render: () => counters.render++,
    state,
    FormData
  });
  vm.runInContext(source, context);
  return { api: context.API, context, calls, messages, warnings, listeners, counters, state };
}

test('API доступен как глобальная переменная обычного script', () => {
  const { api, context } = setup();
  assert.equal(vm.runInContext('typeof API.get', context), 'function');
  assert.equal(typeof api.upload, 'function');
  api.map.owner = value => value;
  assert.equal(api.map.owner('owner'), 'owner');
});

for (const [config, expected] of [[undefined, false], [{ api: false }, false],
  [{ api: true }, true], [{ api: { owner: true } }, true], [{ api: {} }, false]]) {
  test('Флаги API: ' + JSON.stringify(config), () => {
    assert.equal(setup(config).api.on('owner'), expected);
  });
}

test('GET: base URL, cookies и JSON без CSRF-заголовка', async () => {
  const { api, calls } = setup({ base: '/prefix' });
  const result = await api.get('/api/me/');
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, '/prefix/api/me/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.credentials, 'same-origin');
  assert.equal(calls[0].options.headers.Accept, 'application/json');
  assert.equal(calls[0].options.headers['X-CSRFToken'], undefined);
  assert.equal(calls[0].options.body, undefined);
});

for (const [name, method] of [['post', 'POST'], ['put', 'PUT']]) {
  test(method + ': JSON и CSRF', async () => {
    const { api, calls } = setup();
    await api[name]('/api/example/', { is_occupied: false });
    const options = calls[0].options;
    assert.equal(options.method, method);
    assert.equal(options.headers['X-CSRFToken'], 'token value');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(options.body), { is_occupied: false });
  });
}

test('POST без тела отправляет {}, PUT и DELETE без тела его не добавляют', async () => {
  const { api, calls } = setup();
  await api.post('/post/');
  await api.put('/put/');
  await api.del('/delete/');
  assert.equal(calls[0].options.body, '{}');
  assert.equal(calls[1].options.body, undefined);
  assert.equal(calls[2].options.body, undefined);
  assert.equal(calls[2].options.method, 'DELETE');
  assert.equal(calls[2].options.headers['X-CSRFToken'], 'token value');
});

test('Загрузка документа: FormData передаётся без ручного Content-Type', async () => {
  const { api, calls } = setup();
  const form = new FormData();
  form.append('kind', 'ownership');
  form.append('file', new Blob(['document']), 'document.txt');
  await api.upload('/api/me/owner/documents/', form);
  assert.equal(calls[0].options.body, form);
  assert.equal(calls[0].options.headers['Content-Type'], undefined);
  assert.equal(calls[0].options.headers['X-CSRFToken'], 'token value');
});

for (const text of ['', '<html>not JSON</html>', 'null']) {
  test('Пустой/не-JSON ответ сохраняет прежний результат null: ' + text, async () => {
    assert.equal(await setup(undefined, { text }).api.get('/api/example/'), null);
  });
}

for (const [text, message] of [
  ['{"error":"Ошибка поля","detail":"Другое"}', 'Ошибка поля'],
  ['{"detail":"Нет доступа"}', 'Нет доступа'],
  ['<html>error</html>', 'Ошибка сервера 403']
]) {
  test('HTTP-ошибка: ' + message, async () => {
    await assert.rejects(setup(undefined, { status: 403, text }).api.get('/api/example/'), error => {
      assert.equal(error.status, 403);
      assert.equal(error.message, message);
      if (text.startsWith('{')) assert.equal(JSON.stringify(error.data), text);
      else assert.equal(error.data, null);
      return true;
    });
  });
}

test('Сбой сети возвращает status=0', async () => {
  await assert.rejects(setup(undefined, { networkError: true }).api.get('/api/example/'), error => {
    assert.equal(error.status, 0);
    assert.equal(error.message, 'Нет связи с сервером');
    return true;
  });
});

test('Без CSRF cookie отправляется пустой токен', async () => {
  const { api, context, calls } = setup();
  context.document.cookie = '';
  await api.post('/api/example/');
  assert.equal(calls[0].options.headers['X-CSRFToken'], '');
});

test('События mesto передают detail и подставляют {} при его отсутствии', () => {
  const { api, listeners } = setup();
  const received = [];
  api.ev('owner-submit', detail => received.push(detail));
  const payload = { owner: { on: true } };
  listeners.get('mesto:owner-submit')({ detail: payload });
  listeners.get('mesto:owner-submit')({});
  assert.equal(received[0], payload);
  assert.equal(JSON.stringify(received[1]), '{}');
});

test('repaint учитывает вкладку и режим разметки', () => {
  const { api, counters, state } = setup();
  api.repaint();
  assert.deepEqual(counters, { map: 1, render: 0 });
  state.edit = true;
  api.repaint();
  assert.deepEqual(counters, { map: 1, render: 0 });
  state.tab = 'account';
  api.repaint();
  assert.deepEqual(counters, { map: 1, render: 1 });
});

test('say и soft обрабатывают неизвестные ошибки', () => {
  const { api, messages, warnings } = setup();
  api.say(new Error('Ошибка'));
  api.say(undefined);
  api.soft(new Error('Тихая ошибка'));
  assert.deepEqual(messages, ['Ошибка', 'Ошибка связи с сервером']);
  assert.deepEqual(warnings, [['[mesto-api]', 'Тихая ошибка']]);
});

test('n2 сохраняет обработку десятичной запятой, пустого значения и NaN', () => {
  const { api } = setup();
  assert.equal(api.n2('12,50'), 12.5);
  assert.equal(api.n2(0), 0);
  for (const value of ['', null, undefined]) assert.equal(api.n2(value), null);
  assert.equal(Number.isNaN(api.n2('ошибка')), true);
});
