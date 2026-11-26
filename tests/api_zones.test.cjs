const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const sources = ['data/mesto-data.js', 'api/client.js', 'api/zones.js'].map(file => ({
  file,
  text: fs.readFileSync(path.join(root, 'static/js', file), 'utf8')
}));
const plain = value => JSON.parse(JSON.stringify(value));
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  const geometry = { type: 'Polygon', coordinates: [[
    [27.66, 53.95], [27.66005, 53.95], [27.66005, 53.95003],
    [27.66, 53.95003], [27.66, 53.95]
  ]] };
  return {
    type: 'FeatureCollection', dataset: 'canonical-v1',
    zones: ['zone-A', 'zone-B'].map((id, index) => ({
      id, name: 'Зона ' + (index + 1), display_number: index + 1,
      display_order: index + 1, street_id: 'street-A', street_name: 'Улица', appearance: {}
    })),
    features: ['spot-A', 'spot-B', 'spot-C'].map((id, index) => ({
      type: 'Feature', geometry,
      properties: {
        id, code: id, zone: index === 2 ? 'zone-B' : 'zone-A', block: '',
        display_number: index === 2 ? 1 : index + 1,
        display_order: index === 2 ? 1 : index + 1,
        row_id: 'row-A', appearance: {}, is_occupied: index === 1,
        updated_at: null, usual_free_percent: null
      }
    }))
  };
}

function setup(config = {}) {
  const h = {
    calls: [], messages: [], warnings: [], intervals: [], timeouts: [], resets: 0,
    renders: 0, repaints: 0, rollbacks: [], revoked: [], listeners: new Map(),
    respond: url => ({ body: url === '/api/spots/' ? fixture() : [] })
  };
  const document = {
    hidden: false, cookie: 'csrftoken=test-token',
    addEventListener(name, callback) {
      const list = h.listeners.get(name) || [];
      list.push(callback);
      h.listeners.set(name, list);
    }
  };
  const state = {
    tab: 'map', edit: false, sel: 'zone-A', spot: 'spot-A',
    over: { old: { busy: true, by: 'user', at: 1 } },
    marks: [], last: null, helped: 0
  };
  h.context = vm.createContext({
    document, state, window: { MESTO_CONFIG: config, console: {} },
    console: { warn: (...args) => h.warnings.push(args) },
    localStorage: { getItem: () => null, setItem() {} },
    MAP: { reset: () => h.resets++ },
    SPOTS: { setBay: (zone, index, busy, by) => {
      h.rollbacks.push({ id: zone.bays[index].id, busy, by });
      state.over[zone.bays[index].id] = { busy, by, at: 1 };
    } },
    BONUS: { revoke: mark => h.revoked.push(mark) },
    pad: n => String(n).padStart(2, '0'),
    toast: message => h.messages.push(message),
    render: () => h.renders++, refreshMap: () => h.repaints++,
    setInterval: (fn, ms) => h.intervals.push({ fn, ms }),
    setTimeout: (fn, ms) => h.timeouts.push({ fn, ms }),
    fetch: async (url, options) => {
      h.calls.push({ url, method: options.method, body: options.body, headers: options.headers });
      const reply = await h.respond(url, options);
      const status = reply.status ?? 200;
      return {
        ok: status >= 200 && status < 300, status,
        text: async () => reply.text !== undefined ? reply.text : JSON.stringify(reply.body)
      };
    }
  });
  for (const source of sources) vm.runInContext(source.text, h.context, { filename: source.file });
  h.api = h.context.API;
  h.state = state;
  h.document = document;
  h.seed = () => h.context.applyCanonical(fixture());
  h.bay = id => h.context.ZS.flatMap(zone => zone.bays).find(bay => bay.id === id);
  h.emit = (name, detail) => {
    for (const listener of h.listeners.get('mesto:' + name) || []) listener({ detail });
  };
  return h;
}

function spotMark(changes = {}) {
  return { sp: true, spotId: 'spot-A', zone: 'zone-A', kind: 'busy', prevBusy: false,
    hour: 12, day: 'wd', time: '12:00', ...changes };
}

function zoneMark(changes = {}) {
  return { zone: 'zone-A', kind: 'free', hour: 12, day: 'wd', time: '12:00', ...changes };
}

test('Загрузка использует настоящую applyCanonical и сохраняет ID, геометрию и выбор зоны', async () => {
  const h = setup();
  const promise = h.api.loadSpots();
  assert.equal(h.context.SPOT_DATA.status, 'loading');
  await promise;
  assert.equal(h.context.SPOT_DATA.status, 'ready');
  assert.deepEqual(plain(h.context.ZS.map(zone => zone.id)), ['zone-A', 'zone-B']);
  assert.equal(h.bay('spot-A').num, 1);
  assert.equal(h.bay('spot-B').num, 2);
  assert.deepEqual(plain(h.bay('spot-A').geometry), fixture().features[0].geometry);
  assert.equal(h.state.sel, 'zone-A');
  assert.equal(h.state.spot, null);
  assert.deepEqual(plain(h.state.over), {});
  assert.equal(h.resets, 1);
  assert.equal(h.renders, 2);
});

test('После загрузки исчезнувшая выбранная зона заменяется существующей', async () => {
  const h = setup();
  h.state.sel = 'removed';
  delete h.context.MAP.reset;
  await h.api.loadSpots();
  assert.ok(h.context.ZS.some(zone => zone.id === h.state.sel));
  assert.equal(h.context.SPOT_DATA.status, 'ready');
});

test('Ошибка загрузки отображается, повторная загрузка восстанавливает ready', async () => {
  const h = setup();
  h.respond = () => ({ status: 503, body: { error: 'Сервис недоступен' } });
  await h.api.loadSpots();
  assert.equal(h.context.SPOT_DATA.status, 'error');
  assert.equal(h.context.SPOT_DATA.error, 'Сервис недоступен');
  h.respond = () => ({ body: fixture() });
  await h.api.loadSpots();
  assert.equal(h.context.SPOT_DATA.status, 'ready');
  assert.equal(h.context.SPOT_DATA.error, '');
});

for (const invalid of ['dataset', 'duplicate-id', 'empty', 'not-json']) {
  test('Некорректная загрузка не заменяет существующую карту: ' + invalid, async () => {
    const h = setup();
    h.seed();
    const before = h.context.ZS;
    const data = fixture();
    if (invalid === 'dataset') data.dataset = 'wrong';
    if (invalid === 'duplicate-id') data.features[1].properties.id = 'spot-A';
    if (invalid === 'empty') data.features = [];
    h.respond = () => invalid === 'not-json' ? { text: '<html>error</html>' } : { body: data };
    await h.api.loadSpots();
    assert.equal(h.context.SPOT_DATA.status, 'error');
    assert.equal(h.context.ZS, before);
    assert.equal(h.resets, 0);
  });
}

test('Во время POST полная загрузка не отправляет GET', async () => {
  const h = setup();
  h.api.spotPending = true;
  await h.api.loadSpots();
  assert.equal(h.calls.length, 0);
  assert.equal(h.renders, 0);
});

test('Обновление статусов находит места по ID/code, независимо от порядка ответа', async () => {
  const h = setup();
  h.seed();
  const geometry = h.bay('spot-A').geometry;
  h.respond = () => ({ body: { features: [
    { properties: { id: 'spot-B', is_occupied: false } },
    { properties: { code: 'spot-A', is_occupied: true } },
    { properties: { id: 'absent', is_occupied: true } }
  ] } });
  await h.api.refreshStatuses();
  assert.equal(h.bay('spot-A').isOccupied, true);
  assert.equal(h.bay('spot-B').isOccupied, false);
  assert.equal(h.bay('spot-A').geometry, geometry);
  assert.equal(h.state.spot, 'spot-A');
  assert.equal(h.repaints, 1);
  assert.equal(h.resets, 0);
});

for (const value of [false, null, 'unknown']) {
  test('При обновлении только true означает занято: ' + value, async () => {
    const h = setup();
    h.seed();
    h.respond = () => ({ body: { features: [
      { properties: { id: 'spot-B', is_occupied: value } }
    ] } });
    await h.api.refreshStatuses();
    assert.equal(h.bay('spot-B').isOccupied, false);
  });
}

test('Неизменившиеся статусы не вызывают перерисовку', async () => {
  const h = setup();
  h.seed();
  await h.api.refreshStatuses();
  assert.equal(h.repaints, 0);
});

for (const condition of ['pending', 'hidden', 'tab', 'edit']) {
  test('Опрос пропускается: ' + condition, async () => {
    const h = setup();
    if (condition === 'pending') h.api.spotPending = true;
    if (condition === 'hidden') h.document.hidden = true;
    if (condition === 'tab') h.state.tab = 'account';
    if (condition === 'edit') h.state.edit = true;
    await h.api.refreshStatuses();
    assert.equal(h.calls.length, 0);
  });
}

test('Ответ фонового GET игнорируется, если во время запроса начался POST', async () => {
  const h = setup();
  h.seed();
  let release;
  h.respond = () => new Promise(resolve => { release = resolve; });
  const pending = h.api.refreshStatuses();
  h.api.spotPending = true;
  release({ body: { features: [{ properties: { id: 'spot-A', is_occupied: true } }] } });
  await pending;
  assert.equal(h.bay('spot-A').isOccupied, false);
  assert.equal(h.repaints, 0);
});

test('Ошибка фонового опроса оставляет карту и записывается в консоль', async () => {
  const h = setup();
  h.seed();
  h.respond = () => ({ status: 503, body: { error: 'Временно недоступно' } });
  await h.api.refreshStatuses();
  assert.equal(h.warnings.length, 1);
  assert.equal(h.messages.length, 0);
  assert.equal(h.bay('spot-B').isOccupied, true);
});

for (const kind of ['busy', 'free']) {
  test('Отметка места отправляет постоянный ID и boolean: ' + kind, async () => {
    const h = setup({ api: { marks: true } });
    h.seed();
    const mark = spotMark({ kind });
    h.emit('mark', { mark });
    assert.equal(h.api.spotPending, true);
    await settle();
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].url, '/api/spots/spot-A/status/');
    assert.equal(h.calls[0].method, 'POST');
    assert.deepEqual(JSON.parse(h.calls[0].body), { is_occupied: kind === 'busy' });
    assert.equal(h.bay('spot-A').isOccupied, kind === 'busy');
    assert.equal(h.api.spotPending, false);
    assert.ok(h.messages.includes('Отметка сохранена'));
  });
}

test('ID места кодируется для адреса запроса', async () => {
  const h = setup();
  h.seed();
  h.bay('spot-A').id = 'spot ?#';
  h.emit('mark', { mark: spotMark({ spotId: 'spot ?#' }) });
  await settle();
  assert.equal(h.calls[0].url, '/api/spots/spot%20%3F%23/status/');
});

test('При сбое записи возвращается прежний статус и отзываются баллы', async () => {
  const h = setup();
  h.seed();
  const mark = spotMark();
  h.state.last = mark;
  h.state.helped = 1;
  h.respond = () => ({ status: 403, body: { error: 'Нет доступа' } });
  h.emit('mark', { mark });
  await settle();
  assert.deepEqual(h.rollbacks, [{ id: 'spot-A', busy: false, by: 'server' }]);
  assert.equal(h.state.last, null);
  assert.equal(h.state.helped, 0);
  assert.deepEqual(h.revoked, [mark]);
  assert.equal(h.api.spotPending, false);
  assert.ok(h.messages.includes('Нет доступа'));
});

test('Отсутствующее место не отправляется на сервер; BONUS может отсутствовать', async () => {
  const h = setup();
  h.seed();
  delete h.context.BONUS;
  h.emit('mark', { mark: spotMark({ spotId: 'removed' }) });
  await settle();
  assert.equal(h.calls.length, 0);
  assert.equal(h.state.helped, 0);
  assert.ok(h.messages.includes('Место отсутствует в текущем наборе'));
});

for (const previous of [true, false]) {
  test('Отмена отметки восстанавливает прежний статус: ' + previous, async () => {
    const h = setup();
    h.seed();
    h.emit('unmark', { mark: spotMark({ prevBusy: previous }) });
    await settle();
    assert.deepEqual(JSON.parse(h.calls[0].body), { is_occupied: previous });
    assert.equal(h.bay('spot-A').isOccupied, previous);
    assert.equal(h.api.spotPending, false);
  });
}

test('Неизвестный прежний статус не отправляется как boolean при отмене', async () => {
  const h = setup();
  h.seed();
  h.emit('unmark', { mark: spotMark({ prevBusy: null }) });
  await settle();
  assert.equal(h.calls.length, 0);
  assert.deepEqual(h.rollbacks, [{ id: 'spot-A', busy: true, by: 'server' }]);
  assert.match(h.messages[0], /Неизвестный прежний статус/);
});

test('Сбой отмены возвращает статус отменяемой отметки', async () => {
  const h = setup();
  h.seed();
  h.respond = () => ({ status: 500, body: { error: 'Ошибка записи' } });
  h.emit('unmark', { mark: spotMark() });
  await settle();
  assert.deepEqual(h.rollbacks, [{ id: 'spot-A', busy: true, by: 'server' }]);
  assert.equal(h.api.spotPending, false);
});

test('ready загружает места даже при spots:false и создаёт опрос раз в 20 секунд', async () => {
  const h = setup({ api: { spots: false, zones: false, marks: false } });
  h.emit('ready');
  await settle();
  assert.deepEqual(h.calls.map(call => call.url), ['/api/spots/']);
  assert.deepEqual(h.intervals.map(timer => timer.ms), [20000]);
  assert.equal(h.context.SPOT_DATA.status, 'ready');
});

test('Прогнозы зон обновляются только при включённом флаге zones', async () => {
  const h = setup({ api: { zones: true } });
  h.seed();
  h.api.spotPending = true;
  const usual = { wd: [null, 80], we: [50, 60] };
  h.respond = () => ({ body: [{ id: 'zone-A', usual }] });
  h.emit('ready');
  await settle();
  assert.deepEqual(h.calls.map(call => call.url), ['/api/zones/']);
  assert.deepEqual(plain(h.context.ZS[0].usual), usual);
  assert.equal(h.context.ZS[1].usual, null);
});

test('Опрос зонных отметок сохраняет неотправленные и обновляет последнюю серверную', async () => {
  const h = setup({ api: { marks: true } });
  h.api.spotPending = true;
  const local = zoneMark();
  const old = zoneMark({ sid: 7, srv: true });
  h.state.marks = [local, old];
  h.state.last = old;
  h.respond = () => ({ body: [{ id: 7, zone: 'zone-B', kind: 'busy', at: '2026-11-21T09:05:00' }] });
  h.emit('ready');
  await settle();
  assert.equal(h.state.marks.length, 2);
  assert.equal(h.state.marks[0], local);
  assert.equal(h.state.last.sid, 7);
  assert.equal(h.state.last.zone, 'zone-B');
  assert.equal(h.state.last.day, 'we');
  assert.equal(h.state.last.time, '09:05');
  assert.deepEqual(h.intervals.map(timer => timer.ms), [20000, 30000]);
  const timer = h.intervals.find(item => item.ms === 30000);
  h.document.hidden = true;
  timer.fn();
  h.document.hidden = false;
  h.state.tab = 'account';
  timer.fn();
  assert.equal(h.calls.length, 1);
  h.state.tab = 'map';
  timer.fn();
  await settle();
  assert.equal(h.calls.length, 2);
});

test('Зонная отметка при выключенном marks остаётся локальной', async () => {
  const h = setup({ api: { marks: false } });
  const mark = zoneMark();
  h.emit('mark', { mark });
  h.emit('unmark', { mark });
  await settle();
  assert.equal(h.calls.length, 0);
});

test('Зонная отметка отправляет координаты и получает серверный ID', async () => {
  const h = setup({ api: { marks: true } });
  const mark = zoneMark();
  h.respond = () => ({ body: { id: 7 } });
  h.emit('mark', { mark, gps: { lat: 53.95, lng: 27.66, acc: 12 } });
  await settle();
  assert.equal(h.calls[0].url, '/api/zones/zone-A/marks/');
  assert.deepEqual(JSON.parse(h.calls[0].body), { kind: 'free', lat: 53.95, lng: 27.66, accuracy: 12 });
  assert.equal(mark.sid, 7);
});

for (const failure of ['http', 'null']) {
  test('Сбой зонной отметки откатывает локальное состояние: ' + failure, async () => {
    const h = setup({ api: { marks: true } });
    const mark = zoneMark();
    h.state.marks = [mark];
    h.state.last = mark;
    h.state.helped = 1;
    h.respond = () => failure === 'http'
      ? { status: 400, body: { error: 'Ошибка отметки' } } : { body: null };
    h.emit('mark', { mark });
    await settle();
    assert.equal(h.state.marks.length, 0);
    assert.equal(h.state.last, null);
    assert.equal(h.state.helped, 0);
    assert.equal(h.messages.length, 1);
  });
}

test('Отмена зонной отметки отправляет DELETE по серверному ID', async () => {
  const h = setup({ api: { marks: true } });
  h.emit('unmark', { mark: zoneMark({ sid: 7 }) });
  await settle();
  assert.equal(h.calls[0].url, '/api/zones/zone-A/marks/7/');
  assert.equal(h.calls[0].method, 'DELETE');
});

test('Отмена ещё не отправленной зонной отметки ждёт 800 мс перед проверкой ID', async () => {
  const h = setup({ api: { marks: true } });
  const mark = zoneMark();
  h.emit('unmark', { mark });
  assert.equal(h.calls.length, 0);
  assert.equal(h.timeouts[0].ms, 800);
  mark.sid = 7;
  h.timeouts[0].fn();
  await settle();
  assert.equal(h.calls[0].url, '/api/zones/zone-A/marks/7/');
});

test('Пустые события при выключенных marks безопасно игнорируются', async () => {
  const h = setup();
  h.emit('mark', {});
  h.emit('unmark', { mark: null });
  await settle();
  assert.equal(h.calls.length, 0);
});

test('Пустые события при включённых marks также безопасно игнорируются', async () => {
  const h = setup({ api: { marks: true } });
  h.emit('mark', {});
  h.emit('mark', { mark: null });
  h.emit('unmark', {});
  await settle();
  assert.equal(h.calls.length, 0);
  assert.equal(h.messages.length, 0);
});
