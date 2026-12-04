const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Run the actual compiled legacy API and auth scripts, not a duplicate implementation.
const scripts = ['api/client', 'auth/auth'].map(name => fs.readFileSync(path.join(__dirname, '../static/js/' + name + '.js'), 'utf8'));
const profile = { id: 7, name: 'Тест', surname: 'Тест', patronymic: '', phone: '+375290000000', email: 'mobile@example.test', passport_set: false, owner: null };
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve, reject; const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; }); return { promise, resolve, reject }; }
function response(status, data = null) { return { ok: status >= 200 && status < 300, status, text: async () => data === null ? '' : JSON.stringify(data) }; }
function setup({ authenticated = false, api = true, respond = () => response(200, profile) } = {}) {
  const actions = {}, events = new Map(), messages = [], requests = [], dispatched = [];
  const state = { user: authenticated ? { id: 7, name: 'Тест' } : null, authMode: 'login', tab: 'account', gate: '', bookings: [], mine: [] };
  const inputs = { '#lg-e': { value: profile.email }, '#lg-w': { value: 'test-password' }, '#ac-n': { value: profile.name }, '#ac-s': { value: profile.surname }, '#ac-p': { value: profile.phone }, '#ac-e': { value: profile.email }, '#ac-w': { value: 'test-password' } };
  const ctx = vm.createContext({
    Error, state, window: { MESTO_CONFIG: { api }, console: {} },
    document: { cookie: 'csrftoken=synthetic-csrf', querySelector: key => inputs[key] || null, addEventListener(name, fn) { events.set(name, [...(events.get(name) || []), fn]); } },
    $: key => inputs[key] || null, act: (name, fn) => { actions[name] = fn; },
    ownCall: (_name, fallback) => fallback, consentCheck: () => '', consentReset() {},
    toast: text => messages.push(text), render() {}, refreshMap() {},
    emit(name, detail) { dispatched.push(name); for (const fn of events.get('mesto:' + name) || []) fn({ detail }); },
    live: area => ctx.API.on(area),
    fetch: async (url, opts) => { const request = { url, ...opts }; requests.push(request); return respond(request); },
  });
  scripts.forEach(source => vm.runInContext(source, ctx));
  return { actions, state, messages, requests, dispatched, fire: ctx.emit };
}

test('registration does not expose a session before Django confirms it', async () => {
  const pending = deferred(); const h = setup({ respond: () => pending.promise });
  h.actions.signup(); h.actions.signup();
  assert.equal(h.state.user, null);
  assert.equal(h.requests.length, 1);
  assert.ok(!h.messages.includes('Аккаунт создан'));
  pending.resolve(response(200, profile)); await flush();
  assert.equal(h.state.user.id, 7); assert.ok(h.messages.includes('Аккаунт создан'));
});
test('registration failure does not display a success or a guest as logged in', async () => {
  const h = setup({ respond: () => response(400, { error: 'Тестовый отказ' }) });
  h.actions.signup(); await flush();
  assert.equal(h.state.user, null); assert.equal(h.state.authMode, 'new');
  assert.equal(h.state.gate, 'Тестовый отказ'); assert.ok(!h.messages.includes('Аккаунт создан'));
});
test('login serializes repeated requests and only exposes a confirmed profile', async () => {
  const pending = deferred(); const h = setup({ respond: () => pending.promise });
  h.actions.login(); h.actions.login(); assert.equal(h.requests.length, 1); assert.equal(h.state.user, null);
  pending.resolve(response(200, profile)); await flush(); assert.equal(h.state.user.id, 7);
});
test('logout waits for HTTP 204, retains CSRF and rejects redirects', async () => {
  const pending = deferred(); const h = setup({ authenticated: true, respond: () => pending.promise });
  h.state.bookings.push('booking'); h.state.mine.push('listing');
  h.actions.logout(); h.actions.logout();
  assert.equal(h.state.user.id, 7); assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].url, '/api/auth/logout/'); assert.equal(h.requests[0].method, 'POST');
  assert.equal(h.requests[0].credentials, 'same-origin'); assert.equal(h.requests[0].headers['X-CSRFToken'], 'synthetic-csrf');
  assert.equal(h.requests[0].redirect, 'error'); assert.ok(!h.dispatched.includes('logout'));
  pending.resolve(response(204)); await flush();
  assert.equal(h.state.user, null); assert.equal(h.state.bookings.length + h.state.mine.length, 0);
  assert.equal(h.dispatched.filter(n => n === 'logout').length, 1);
});
for (const status of [200, 403, 503]) test(`logout with HTTP ${status} is not presented as confirmed; retry works`, async () => {
  let count = 0;
  const h = setup({ authenticated: true, respond: () => response(++count === 1 ? status : 204) });
  h.actions.logout(); await flush(); assert.equal(h.state.user.id, 7); assert.ok(!h.dispatched.includes('logout'));
  assert.ok(h.messages.some(s => s.includes('Не удалось подтвердить выход')));
  h.actions.logout(); await flush(); assert.equal(h.state.user, null);
});
test('network failure cannot falsely confirm logout', async () => {
  const h = setup({ authenticated: true, respond: () => Promise.reject(new Error('offline')) });
  h.actions.logout(); await flush(); assert.equal(h.state.user.id, 7); assert.ok(!h.dispatched.includes('logout'));
});
for (const action of ['login', 'signup']) test(`queued logout follows pending ${action} instead of racing it`, async () => {
  const pending = deferred(); const h = setup({ respond: req => req.url.includes('logout') ? response(204) : pending.promise });
  h.actions[action](); h.actions.logout(); assert.equal(h.requests.length, 1);
  pending.resolve(response(200, profile)); await flush();
  assert.deepEqual(h.requests.map(r => r.url), [`/api/auth/${action === 'signup' ? 'register' : action}/`, '/api/auth/logout/']);
  assert.equal(h.state.user, null); assert.equal(h.dispatched.filter(n => n === 'logout').length, 1);
});
test('a stale /api/me response cannot restore a session after logout', async () => {
  const pending = deferred(); const h = setup({ authenticated: true, respond: req => req.method === 'GET' ? pending.promise : response(204) });
  h.fire('ready'); h.actions.logout(); await flush(); assert.equal(h.state.user, null);
  pending.resolve(response(200, profile)); await flush(); assert.equal(h.state.user, null);
});
test('local demo mode does not send authentication requests', async () => {
  const h = setup({ api: false }); h.actions.signup(); assert.ok(h.state.user); h.actions.logout(); assert.equal(h.state.user, null); assert.equal(h.requests.length, 0);
});
