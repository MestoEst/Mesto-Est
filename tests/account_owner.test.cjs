const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const sources = ['core/util', 'api/client', 'api/owner', 'auth/auth', 'features/account/account', 'features/owner/owner']
  .map(file => fs.readFileSync(path.join(__dirname, '../static/js/' + file + '.js'), 'utf8'));
const flush = () => new Promise(resolve => setImmediate(resolve));
const userResponse = { id: 7, name: 'Анна', surname: 'Тест', patronymic: '', phone: '+375290000000', email: 'test@example.test', passport_set: false, owner: { is_owner: false } };
const copy = value => JSON.parse(JSON.stringify(value));
class Element {
  constructor(attrs = {}) { this.attrs = attrs; this.value = ''; this.checked = false; this.disabled = false; }
  getAttribute(name) { return this.attrs[name] ?? null; }
  closest() { return this; }
}
class Input extends Element {}
class Select extends Element {}
class Button extends Element {}
function setup({ api = true, respond = () => userResponse } = {}) {
  const events = new Map(), actions = {}, inputs = {}, requests = [], messages = [], intervals = new Map();
  let intervalId = 0, consentError = '';
  const state = { user: null, tab: 'account', gate: '', accepted: {}, bookings: [], incoming: [], mine: [], helped: 0 };
  const document = {
    cookie: 'csrftoken=unit-test', querySelector: selector => inputs[selector] || null, getElementById: () => null,
    addEventListener(name, fn) { events.set(name, [...(events.get(name) || []), fn]); },
    dispatchEvent(event) { for (const fn of events.get(event.type) || []) fn(event); return true; }
  };
  const context = vm.createContext({
    Error, FormData, File, Blob, Element, HTMLInputElement: Input, HTMLSelectElement: Select, HTMLButtonElement: Button,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
    document, window: { MESTO_CONFIG: { api }, console: {} }, location: { search: '' }, console: { warn() {} }, state,
    act: (name, fn) => { actions[name] = fn; }, toast: message => messages.push(message), render() {}, refreshMap() {},
    VIEWS: {}, BONUS: { card: () => '' },
    STREETS: [{ id: 'street-1', name: 'Тестовая улица', zones: ['zone-1'] }],
    street: id => id === 'street-1' ? { zones: ['zone-1'] } : undefined,
    zone: id => id === 'zone-1' ? { bays: [{ num: 1 }, { num: 3 }] } : undefined,
    listing: id => state.mine.find(item => item.id === id), lname: item => item?.title || 'Место', parkName: () => 'Тестовая улица',
    consentHtml: () => '', consentCheck: () => consentError, consentReset() {},
    setInterval(fn, delay) { const id = ++intervalId; intervals.set(id, { fn, delay }); return id; },
    clearInterval: id => intervals.delete(id),
    fetch: async (url, options) => {
      const request = { url, ...options }; requests.push(request);
      const result = await respond(request), status = result?.httpStatus || (url === '/api/auth/logout/' ? 204 : 200);
      return { ok: status < 400, status, text: async () => status === 204 ? '' : JSON.stringify(result?.httpStatus ? { error: result.message } : result) };
    }
  });
  for (const source of sources) vm.runInContext(source, context);
  return {
    context, state, actions, inputs, requests, messages, intervals,
    consentError(value) { consentError = value; },
    fire(name, detail) { document.dispatchEvent({ type: 'mesto:' + name, detail }); },
    dom(name, target) { document.dispatchEvent({ type: name, target }); },
    input(id, value) { inputs[id] = Object.assign(new Input(), { value }); },
    login() { state.user = { id: 7, name: 'Анна', surname: 'Тест', patr: '', phone: '', email: '', pid: null, passport: null, owner: context.OWN.take() }; return state.user; }
  };
}
function fields(h, overrides = {}) {
  for (const [id, value] of Object.entries({ '#ac-n': 'Анна', '#ac-s': 'Тест', '#ac-o': '', '#ac-p': '+375290000000', '#ac-e': 'test@example.test', '#ac-w': 'test-password', ...overrides })) h.input(id, value);
}
function ownerWithDocs(h) {
  const owner = h.context.OWN.get();
  Object.assign(owner, { on: true, parking: 'street-1', place: '1', status: 'draft', docs: [
    { id: 'f1', kind: 'title', name: 'title.pdf', size: 4, file: new File(['test'], 'title.pdf', { type: 'application/pdf' }) },
    { id: 'f2', kind: 'tp', name: 'plan.pdf', size: 4, file: new File(['test'], 'plan.pdf', { type: 'application/pdf' }) }
  ] });
  return owner;
}
test('Общие функции: десятичная запятая, деньги, даты, экранирование', () => {
  const { context: c } = setup();
  assert.equal(c.parseP('12,34'), 12.34); assert.ok(Number.isNaN(c.parseP('-1')));
  assert.equal(c.money(1.236), '1,24 Br'); assert.equal(c.fmtD('2026-11-26'), '26 нояб.');
  assert.equal(c.ymd(c.pdate('2026-11-26')), '2026-11-26');
  assert.equal(c.esc('<a "&\'>'), '&lt;a &quot;&amp;&#39;&gt;');
  assert.equal(c.fullName({ surname: '<Тест>', name: 'Анна', patr: '' }), '&lt;Тест&gt; Анна');
});
test('Глобальные мосты передают аргументы и возвращают результат', () => {
  const { context: c } = setup(); c.MAP.sum = (a, b) => a + b;
  assert.equal(c.mapCall('sum', 2, 3), 5); assert.equal(c.mapCall('missing'), undefined);
  assert.equal(c.ownCall('canPublish', true), false); c.OWN = undefined;
  assert.equal(c.ownCall('card', 'fallback', 'signup'), 'fallback');
});
test('Ответ Django преобразуется в владельца и серверные ID документов', () => {
  const h = setup(), owner = h.context.API.map.owner({ is_owner: true, status: 'rejected', reject_reason: 'Не видно номера', documents: [{ id: 12, kind: 'tp', name: 'plan.pdf', size: 50 }] });
  assert.equal(owner.reason, 'Не видно номера');
  assert.deepEqual(copy(owner.docs[0]), { id: 's12', sid: 12, kind: 'tp', name: 'plan.pdf', size: 50 });
  assert.equal(h.context.API.map.owner(null).status, 'none');
});
test('ready восстанавливает сессию, профиль и статус владельца', async () => {
  const h = setup({ respond: () => ({ ...userResponse, owner: { is_owner: true, status: 'verified' } }) });
  h.fire('ready'); await flush(); assert.equal(h.state.user.id, 7); assert.equal(h.state.user.owner.status, 'verified');
  assert.equal(h.requests[0].url, '/api/me/');
});
test('401 при восстановлении сессии оставляет пользователя гостем', async () => {
  const h = setup({ respond: () => ({ httpStatus: 401, message: 'Войдите' }) }); h.fire('ready'); await flush();
  assert.equal(h.state.user, null); assert.equal(h.messages.length, 0);
});
for (const [name, overrides, consent] of [
  ['обязательные поля', { '#ac-n': '' }, ''], ['почта', { '#ac-e': 'wrong' }, ''],
  ['пароль', { '#ac-w': '123' }, ''], ['согласие', {}, 'Примите документы']
]) test('Регистрация проверяет: ' + name, async () => {
  const h = setup(); fields(h, overrides); h.consentError(consent); h.actions.signup(); await flush();
  assert.equal(h.requests.length, 0); assert.equal(h.state.user, null); assert.ok(h.messages.length);
});
test('Регистрация без полей формы не падает и ничего не отправляет', () => {
  const h = setup(); h.actions.signup(); assert.equal(h.requests.length, 0); assert.match(h.messages[0], /Заполните/);
});
test('Регистрация отправляет поля API и принимает профиль', async () => {
  const h = setup(); fields(h); h.actions.signup(); await flush();
  assert.equal(h.requests[0].url, '/api/auth/register/');
  assert.equal(JSON.parse(h.requests[0].body).patronymic, '');
  assert.equal(JSON.parse(h.requests[0].body).password, 'test-password'); assert.equal(h.state.user.id, 7);
});
for (const [name, reply] of [['отказ сервера', { httpStatus: 400, message: '<b>Почта занята</b>' }], ['пустой ответ', null]]) {
  test('Регистрация корректно обрабатывает: ' + name, async () => {
    const h = setup({ respond: () => reply }); fields(h); h.actions.signup(); await flush();
    assert.equal(h.state.user, null); assert.equal(h.state.authMode, 'new'); assert.ok(h.state.gate);
    assert.ok(!h.context.accountView().includes('<b>Почта занята</b>'));
  });
}
test('Ответ регистрации после выхода не восстанавливает старый профиль', async () => {
  let resolve;
  const h = setup({ respond: req => req.url.includes('register') ? new Promise(r => { resolve = r; }) : {} });
  fields(h); h.actions.signup(); h.actions.logout(); resolve(userResponse); await flush(); assert.equal(h.state.user, null);
});
test('Вход и выход используют API, выход очищает мои места и брони', async () => {
  const h = setup(); h.input('#lg-e', ' test@example.test '); h.input('#lg-w', 'test-password'); h.actions.login(); await flush();
  assert.equal(h.state.user.id, 7); assert.equal(JSON.parse(h.requests[0].body).email, 'test@example.test');
  h.state.bookings.push({ id: 'b1' }); h.state.mine.push({ id: 'l1' }); h.actions.logout(); await flush();
  assert.equal(h.state.user, null); assert.equal(h.state.bookings.length + h.state.mine.length, 0);
  assert.ok(h.requests.some(r => r.url === '/api/auth/logout/'));
});
test('Отключённый auth сохраняет локальную регистрацию без запросов', async () => {
  const h = setup({ api: false }); fields(h); h.actions.signup(); h.fire('ready'); await flush();
  assert.equal(h.state.user.name, 'Анна'); assert.equal(h.requests.length, 0);
});
test('Паспорт: гость игнорируется, неверный номер не отправляется', () => {
  const h = setup(); h.actions.passport(); h.login(); h.input('#pp-i', 'wrong'); h.input('#pp-n', 'wrong'); h.actions.passport();
  assert.equal(h.requests.length, 0); assert.match(h.messages[0], /Идентификационный номер/);
});
test('Запоздалый ответ паспорта не изменяет другой аккаунт', async () => {
  let resolve;
  const h = setup({ respond: () => new Promise(r => { resolve = r; }) }); h.login();
  h.fire('passport', { pid: '3010190A001PB1', passport: 'MP1234567' });
  const next = { ...h.state.user, id: 8, pid: null }; h.state.user = next;
  resolve({ pid_masked: '301••••••PB1' }); await flush(); assert.equal(next.pid, null);
});
test('Полнота документов и номер места проверяются по фактическим номерам улицы', () => {
  const h = setup(), o = ownerWithDocs(h); assert.equal(h.context.OWN.complete(o), true);
  o.place = '2'; assert.match(h.context.OWN.placeErr(o), /нет места №2/); assert.equal(h.context.OWN.complete(o), false);
  o.parking = 'other'; o.addr = ''; assert.equal(h.context.OWN.complete(o), false);
  o.addr = 'Тестовый адрес'; assert.equal(h.context.OWN.complete(o), true);
  o.docs.pop(); assert.equal(h.context.OWN.complete(o), false);
});
test('Выбор на карте запоминает постоянный ID, ручной номер сбрасывает его', () => {
  const h = setup(); h.context.OWN.setPlace('street-1', 3, 'permanent-id'); assert.equal(h.context.OWN.get().spotId, 'permanent-id');
  h.dom('input', Object.assign(new Input({ 'data-own': 'place' }), { value: '1' })); assert.equal(h.context.OWN.get().spotId, null);
});
test('Файл: PDF добавляется, однотипный заменяется, размер и расширение проверяются', () => {
  const h = setup({ api: false });
  const change = file => h.dom('change', Object.assign(new Input({ 'data-own-file': 'title' }), { files: [file] }));
  change(new File(['test'], 'a.pdf', { type: 'application/pdf' })); change(new File(['next'], 'b.pdf', { type: 'application/pdf' }));
  assert.equal(h.context.OWN.get().docs.length, 1); assert.equal(h.context.OWN.get().docs[0].name, 'b.pdf');
  change(new File(['test'], 'bad.exe', { type: 'application/octet-stream' }));
  change({ name: 'large.pdf', type: 'application/pdf', size: 10 * 1048576 + 1 });
  assert.equal(h.context.OWN.get().docs[0].name, 'b.pdf'); assert.equal(h.messages.length, 2);
});
test('Владелец игнорирует события без элемента и неизвестный вид файла', () => {
  const h = setup(); for (const kind of ['input', 'change', 'click']) h.dom(kind, null);
  h.dom('change', Object.assign(new Input({ 'data-own-file': 'unknown' }), { files: [new File(['x'], 'a.pdf')] }));
  assert.equal(h.context.OWN.get().docs.length, 0);
});
test('Загрузка: PUT полей перед multipart, серверный ID сохраняется', async () => {
  const h = setup({ respond: req => req.url.endsWith('documents/') ? { id: 19, kind: 'title', name: 'title.pdf', size: 4 } : {} });
  h.login(); const o = ownerWithDocs(h); h.fire('owner-doc', { owner: o, doc: o.docs[0] }); await flush();
  assert.deepEqual(h.requests.map(r => r.method), ['PUT', 'POST']);
  assert.equal(h.requests[1].body.get('kind'), 'title'); assert.equal(h.requests[1].body.get('file').name, 'title.pdf'); assert.equal(o.docs[0].sid, 19);
});
for (const [name, reply] of [['сетевая ошибка', 'network'], ['пустой ответ', null]]) {
  test('Сбой загрузки убирает неотправленный документ: ' + name, async () => {
    const h = setup({ respond: req => { if (!req.url.endsWith('documents/')) return {}; if (reply === 'network') throw new Error('Сеть'); return reply; } });
    h.login(); const o = ownerWithDocs(h), failed = o.docs[0]; h.fire('owner-doc', { owner: o, doc: failed }); await flush();
    assert.equal(o.docs.includes(failed), false); assert.equal(o.docs.length, 1); assert.ok(h.messages.length);
  });
}
test('Удаление отправляется только для документа с серверным ID', async () => {
  const h = setup(); const owner = h.login().owner;
  h.fire('owner-doc-remove', { owner, doc: { id: 'f1' } });
  h.fire('owner-doc-remove', { owner, doc: { id: 's5', sid: 5 } }); await flush();
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].method, 'DELETE'); assert.equal(h.requests[0].url, '/api/me/owner/documents/5/');
});
test('При регистрации поля и документы отправляются последовательно, затем submit', async () => {
  const h = setup({ respond: req => req.url.endsWith('documents/') ? { id: 20, kind: req.body.get('kind'), name: 'test.pdf', size: 4 } : { is_owner: true, status: 'pending' } });
  h.login(); const o = ownerWithDocs(h); o.status = 'pending'; h.fire('registered', { owner: o }); await flush();
  assert.deepEqual(h.requests.map(r => r.url), ['/api/me/owner/', '/api/me/owner/documents/', '/api/me/owner/documents/', '/api/me/owner/submit/']);
  assert.equal(h.state.user.owner.status, 'pending'); assert.equal(h.intervals.size, 1);
});
test('Ошибка первого файла останавливает очередь регистрации и перечитывает владельца', async () => {
  const h = setup({ respond: req => req.url.endsWith('documents/') ? { httpStatus: 400, message: 'Не принят' } : { is_owner: true, status: 'draft' } });
  h.login(); const o = ownerWithDocs(h); o.status = 'pending'; h.fire('registered', { owner: o }); await flush();
  assert.deepEqual(h.requests.map(r => r.method), ['PUT', 'POST', 'GET']); assert.equal(h.state.user.owner.status, 'draft'); assert.match(h.messages[0], /документы не отправились/);
});
test('Опрос получает решение, сохраняет ID места и выключает таймер', async () => {
  const h = setup({ respond: req => ({ is_owner: true, status: req.method === 'GET' ? 'verified' : 'pending' }) });
  h.login(); const o = ownerWithDocs(h); o.spotId = 'stable-123'; h.fire('owner-submit', { owner: o }); await flush();
  const timer = [...h.intervals.values()][0]; assert.equal(timer.delay, 10000); timer.fn(); await flush();
  assert.equal(h.state.user.owner.status, 'verified'); assert.equal(h.state.user.owner.spotId, 'stable-123'); assert.equal(h.intervals.size, 0);
});
test('Ответ опроса старого аккаунта игнорируется после смены пользователя', async () => {
  let resolve;
  const h = setup({ respond: req => req.method === 'GET' ? new Promise(r => { resolve = r; }) : { is_owner: true, status: 'pending' } });
  h.login(); const o = ownerWithDocs(h); h.fire('owner-submit', { owner: o }); await flush(); [...h.intervals.values()][0].fn();
  const next = { ...h.state.user, id: 8, owner: { ...o, status: 'draft' } }; h.state.user = next;
  resolve({ is_owner: true, status: 'verified' }); await flush(); assert.equal(next.owner.status, 'draft');
  h.actions.logout(); await flush(); assert.equal(h.intervals.size, 0);
});
for (const [name, result] of [['отказ', { httpStatus: 400, message: 'Нужен документ' }], ['пустой ответ', null]]) {
  test('Неуспешный submit возвращает draft: ' + name, async () => {
    const h = setup({ respond: req => req.url.endsWith('submit/') ? result : {} }); h.login(); const o = ownerWithDocs(h); o.status = 'pending';
    h.fire('owner-submit', { owner: o }); await flush(); assert.equal(o.status, 'draft'); assert.equal(h.intervals.size, 0); assert.ok(h.messages.length);
  });
}
test('Аккаунт экранирует значения и сохраняет брони, места, запросы', () => {
  const h = setup(); h.login(); h.state.gate = '<img src=x onerror=alert(1)>';
  h.state.mine = [{ id: 'l1', title: 'Место <1>', zone: 'z1', whenText: '<время>' }];
  h.state.bookings = [{ id: 'b1', listing: 'l1', status: 'confirmed', when: '<дата>', qtyText: '<час>', total: 5 }];
  h.state.incoming = [{ ...h.state.bookings[0], status: 'request' }]; const html = h.context.accountView();
  for (const raw of ['<img src=x', '<время>', '<дата>', '<час>', 'Место <1>']) assert.ok(!html.includes(raw));
  for (const text of ['&lt;время&gt;', 'data-a="agree"', 'data-v="ok:b1"', '5 Br']) assert.ok(html.includes(text));
});
test('Карточка владельца экранирует имя документа, адрес и причину отказа', () => {
  const h = setup(), o = ownerWithDocs(h); Object.assign(o, { status: 'rejected', parking: 'other', addr: '"><img src=x>', reason: '<script>x</script>' });
  o.docs[0].name = '<document>.pdf'; const html = h.context.OWN.card('account');
  assert.ok(!html.includes('<script>')); assert.ok(!html.includes('<img src=x>')); assert.ok(html.includes('&lt;document&gt;.pdf')); assert.ok(html.includes('data-oa="submit"'));
});
