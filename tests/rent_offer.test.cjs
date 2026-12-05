const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const read = name => fs.readFileSync(path.join(__dirname, '../static/js/' + name + '.js'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const clone = value => JSON.parse(JSON.stringify(value));
const responseListing = extra => ({ id: 9, title: 'Место', spot_id: 'stable-a', zone: 'z1', owner: 'Тест', hour_price: '3.50', day_price: null, month_price: null, when_text: 'Сегодня', avail: ['today'], ...extra });
const responseBooking = extra => ({ id: 8, listing: 9, fmt: 'hour', qty: 2, qty_text: '2 ч', when_text: 'Сегодня', total: '7.00', status: 'request', ...extra });
function seed(c) {
  const ring = [[27.66, 53.95], [27.66005, 53.95], [27.66005, 53.95003], [27.66, 53.95003], [27.66, 53.95]];
  c.applyCanonical({ type: 'FeatureCollection', dataset: 'canonical-v1',
    zones: ['z1', 'z2'].map((id, i) => ({ id, name: 'Зона ' + (i + 1), display_number: i + 1, display_order: i + 1, street_id: 'street', street_name: 'Улица', appearance: {} })),
    features: ['stable-a', 'stable-b'].map((id, i) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { id, code: id, zone: 'z' + (i + 1), block: '', display_number: 1, display_order: 1, row_id: 'row', appearance: {}, is_occupied: false, updated_at: null, usual_free_percent: null } }))
  }); c.SPOT_DATA.status = 'ready';
}
function setup({ api = false, respond = () => ({}) } = {}) {
  const actions = {}, inputs = {}, changes = {}, listeners = new Map(), requests = [], messages = [], emitted = [];
  let consent = '', modal = '', renders = 0;
  const elements = { '#modal': { hidden: true } };
  const document = {
    cookie: 'csrftoken=test', querySelector: id => elements[id] || null, getElementById: () => null,
    addEventListener(name, cb) { listeners.set(name, [...(listeners.get(name) || []), cb]); },
    dispatchEvent(event) { emitted.push(event); for (const fn of listeners.get(event.type) || []) fn(event); }
  };
  class Input {}
  class Canvas {}
  const c = vm.createContext({
    Error, document, window: { MESTO_CONFIG: { api }, console: {} }, console: { warn() {} },
    localStorage: { getItem: () => null, setItem() {} }, location: { search: '' },
    HTMLInputElement: Input, HTMLCanvasElement: Canvas,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
    act: (name, fn) => { actions[name] = fn; }, onInput: (name, fn) => { inputs[name] = fn; }, onChange: (name, fn) => { changes[name] = fn; },
    VIEWS: {}, render: () => renders++, refreshMap: () => renders++, toast: text => messages.push(text),
    openModal: html => { modal = html; elements['#modal'].hidden = false; }, closeModal: () => { elements['#modal'].hidden = true; }, requiredElement: id => elements[id],
    consentCheck: () => consent, consentReset() {}, consentHtml: () => '',
    AUTH: { needAccount: text => messages.push(text), needPassport: text => messages.push(text) },
    OWN: { canPublish: () => true, badge: () => '', gate: () => '', go() {} },
    fetch: async (url, options) => {
      const req = { url, ...options }; requests.push(req); const result = await respond(req);
      const status = result?.httpStatus || 200;
      return { ok: status < 400, status, text: async () => JSON.stringify(result?.httpStatus ? { error: result.message } : result) };
    }
  });
  for (const name of ['data/mesto-data', 'core/util', 'core/state', 'api/client', 'api/rent', 'features/rent/rent', 'features/offer/offer']) vm.runInContext(read(name), c, { filename: name });
  seed(c);
  const h = { c, actions, inputs, changes, requests, messages, emitted,
    get modal() { return modal; }, get renders() { return renders; },
    consent(value) { consent = value; }, fire(name, detail) { c.emit(name, detail); },
    login() { c.state.user = { id: 1, name: 'Анна', surname: 'Тест', patr: '', phone: '', email: 'test@example.test', pid: '301•••PB1', passport: 'MP•••67', owner: { on: true, parking: 'street', place: '1', spotId: 'stable-b', status: 'verified', docs: [] } }; return c.state.user; },
    listing(extra = {}) { const l = { id: '9', title: 'Место', zone: 'z1', spotId: 'stable-a', num: 1, owner: 'Тест', whenText: 'Сегодня', avail: ['today'], hour: 3.5, ...extra }; c.DISTRICT.listings.push(l); return l; }
  };
  return h;
}
function publication(h, extra = {}) {
  const l = { id: 'm100', title: 'Место', zone: 'z2', spotId: 'stable-b', num: 1, whenText: 'Сегодня', mine: true };
  h.c.state.mine.push(l);
  return { listing: l, offer: { spotId: 'stable-b', zone: 'z2', street: 'street', spot: 1, num: '1', from: '2026-12-01', to: null, allDay: true, t1: '09:00', t2: '18:00', free: false, hour: true, day: false, month: false, hp: '3,50', dp: '15', mp: '180', ev: false, ...extra } };
}
function booking(h) {
  const b = { id: 'b100', listing: '9', status: 'request', total: 7, when: 'Сегодня', qtyText: '2 ч', sig: 'data:image/png;base64,dGVzdA==' };
  h.c.state.bookings.push(b);
  return { booking: b, fmt: 'hour', qty: 2, date: '2026-12-01', time: '19:00', signature: b.sig, mailTo: ['test@example.test'] };
}

test('Загрузка объявлений преобразует строковые цены и разделяет свои и общие', async () => {
  const h = setup({ api: { listings: true }, respond: () => [responseListing(), responseListing({ id: 10, mine: true, hour_price: null, free: true })] });
  h.login(); h.fire('session'); await flush();
  assert.equal(h.c.DISTRICT.listings[0].hour, 3.5); assert.equal(h.c.state.mine[0].id, '10'); assert.equal(h.c.state.mine[0].hour, undefined);
  assert.deepEqual(clone(h.c.mainPrice(h.c.state.mine[0])), ['Бесплатно', '']);
});
test('Брони без пользователя не загружаются; включённый флаг загружает оба списка', async () => {
  const h = setup({ api: { bookings: true }, respond: () => ({ mine: [responseBooking()], incoming: [responseBooking({ id: 12 })] }) });
  h.fire('session'); await flush(); assert.equal(h.requests.length, 0);
  h.login(); h.fire('session'); await flush(); assert.equal(h.c.state.bookings[0].total, 7); assert.equal(h.c.state.incoming[0].id, '12');
});
for (const area of ['listings', 'bookings']) test('Запоздалая загрузка не возвращает данные старого аккаунта: ' + area, async () => {
  let resolve; const h = setup({ api: { [area]: true }, respond: () => new Promise(r => { resolve = r; }) });
  h.login(); h.fire('session'); h.fire('logout'); h.c.state.user = null;
  resolve(area === 'listings' ? [responseListing({ mine: true })] : { mine: [responseBooking()], incoming: [responseBooking()] }); await flush();
  assert.equal(h.c.state.mine.length, 0); assert.equal(h.c.state.bookings.length, 0); assert.equal(h.c.state.incoming.length, 0);
});
test('Публикация передаёт постоянный ID, выбранный тариф и заменяет временный объект', async () => {
  const h = setup({ api: { listings: true }, respond: () => responseListing({ mine: true, spot_id: 'stable-b' }) }); h.login();
  h.fire('publish', publication(h)); await flush(); const body = JSON.parse(h.requests[0].body);
  assert.equal(body.spot_id, 'stable-b'); assert.equal(body.hour_price, 3.5); assert.equal(body.day_price, null);
  assert.equal(body.time_from, null); assert.equal(body.date_to, body.date_from); assert.equal(h.c.state.mine[0].id, '9');
});
for (const [name, response] of [['HTTP', { httpStatus: 400, message: 'Место занято' }], ['пустой ответ', null]]) test('Сбой публикации удаляет только временное объявление: ' + name, async () => {
  const h = setup({ api: { listings: true }, respond: () => response }); h.login(); const saved = { id: 'saved' }; h.c.state.mine.push(saved);
  h.fire('publish', publication(h)); await flush(); assert.deepEqual(clone(h.c.state.mine), [saved]); assert.ok(h.messages.length);
});
test('Бесплатная публикация с выбранным временем не отправляет цены', async () => {
  const h = setup({ api: { listings: true }, respond: () => responseListing({ free: true }) }); h.login();
  h.fire('publish', publication(h, { free: true, hour: false, allDay: false })); await flush();
  const b = JSON.parse(h.requests[0].body); assert.equal(b.hour_price, null); assert.equal(b.free, true); assert.equal(b.time_from, '09:00');
});
test('Серверная бронь сохраняет подпись локального запроса', async () => {
  const h = setup({ api: { bookings: true }, respond: () => responseBooking() }); h.login(); const event = booking(h);
  h.fire('book', event); await flush(); assert.equal(h.c.state.bookings[0].id, '8'); assert.equal(h.c.state.bookings[0].sig, event.signature);
  assert.deepEqual(JSON.parse(h.requests[0].body), { listing: '9', fmt: 'hour', qty: 2, date: '2026-12-01', time: '19:00', accepted_terms: true, signature: event.signature });
});
for (const result of [null, { httpStatus: 400, message: 'Недоступно' }]) test('Сбой бронирования откатывает временную бронь: ' + JSON.stringify(result), async () => {
  const h = setup({ api: { bookings: true }, respond: () => result }); h.login(); h.fire('book', booking(h)); await flush();
  assert.equal(h.c.state.bookings.length, 0); assert.ok(h.messages.length);
});
test('Копия договора получает номер места и подпись, письмо подтверждается ответом API', async () => {
  const h = setup({ api: { contracts: true }, respond: () => ({ emailed: true }) }); h.login(); h.listing(); h.fire('book', booking(h)); await flush();
  assert.equal(h.requests[0].url, '/api/contracts/'); const b = JSON.parse(h.requests[0].body);
  assert.equal(b.place, '1'); assert.equal(b.owner, 'Тест'); assert.match(b.signature, /^data:image\/png/); assert.match(h.messages[0], /почту/);
});
test('Выключенные API-флаги оставляют локальные объявления и брони', async () => {
  const h = setup(); h.login(); h.fire('publish', publication(h)); h.fire('book', booking(h)); h.fire('answer', { id: '8', ok: true }); await flush();
  assert.equal(h.requests.length, 0); assert.equal(h.c.state.mine.length, 1); assert.equal(h.c.state.bookings.length, 1);
});
test('Ответ владельца кодирует ID в URL и обновляет входящий запрос', async () => {
  const h = setup({ api: { bookings: true }, respond: () => responseBooking({ id: 'a/b:c', status: 'confirmed' }) }); h.login();
  h.c.state.incoming = [{ id: 'a/b:c', sig: 'keep' }]; h.fire('answer', { id: 'a/b:c', ok: true }); await flush();
  assert.equal(h.requests[0].url, '/api/bookings/a%2Fb%3Ac/answer/'); assert.equal(h.c.state.incoming[0].status, 'confirmed'); assert.equal(h.c.state.incoming[0].sig, 'keep');
});
test('После отказа ответа владельца входящие брони перечитываются', async () => {
  const h = setup({ api: { bookings: true }, respond: req => req.method === 'POST' ? { httpStatus: 400, message: 'Отказ' } : { incoming: [responseBooking()] } }); h.login();
  h.fire('answer', { id: '8', ok: false }); await flush(); assert.equal(h.requests.length, 2); assert.equal(h.c.state.incoming[0].status, 'request');
});
test('Своё место определяется по постоянному ID при совпадающих номерах в разных зонах', () => {
  const h = setup(); h.login(); const match = h.c.ownBay(); assert.equal(match.b.id, 'stable-b');
  h.c.syncOfferBay(); assert.equal(h.c.offer.zone, 'z2'); assert.equal(h.c.offer.spotId, 'stable-b');
});
test('Другой адрес, отсутствующая улица или неверный номер не дают своё место', () => {
  const h = setup(); const u = h.login();
  for (const parking of ['other', 'missing']) { u.owner.parking = parking; assert.equal(h.c.ownBay(), null); }
  u.owner.parking = 'street'; u.owner.place = '999'; assert.equal(h.c.ownBay(), null);
});
for (const [fmt, field, value, expected] of [['hour', 'hp', '3,50', 3.5], ['day', 'dp', '15', 15], ['month', 'mp', '180', 180], ['free', 'hp', 'bad', true]]) test('Предпросмотр выбранного тарифа: ' + fmt, () => {
  const h = setup(); h.login(); Object.assign(h.c.offer, { fmt, [field]: value }); const p = h.c.previewListing();
  assert.equal(p[fmt], expected); assert.equal(p.spotId, 'stable-b');
});
test('Почасовая цена: нижняя и верхняя границы и десятичная запятая', () => {
  const h = setup(); h.login(); for (const value of ['1', '25', '3,5']) { h.c.offer.hp = value; assert.equal(h.c.priceErr(), ''); }
  for (const value of ['0', '-1', '26', '', 'text']) { h.c.offer.hp = value; assert.ok(h.c.priceErr()); }
});
test('Календарь выбирает диапазон и переключается через границу года', () => {
  const h = setup(); h.actions.cd('2026-12-05'); h.actions.cd('2026-12-03'); assert.equal(h.c.offer.from, '2026-12-03');
  h.actions.cd('2026-12-07'); assert.equal(h.c.offer.to, '2026-12-07'); assert.match(h.c.rangeText(), /3–7 дек/);
  h.c.offer.cm = { y: 2026, m: 11 }; h.actions.cal('1'); assert.deepEqual(clone(h.c.offer.cm), { y: 2027, m: 0 });
});
test('Публикация из формы создаёт одно своё объявление и не допускает повтор места', () => {
  const h = setup(); h.login(); h.actions.cd('2026-12-01'); h.actions.publish();
  assert.equal(h.c.state.mine.length, 1); assert.equal(h.c.state.mine[0].spotId, 'stable-b');
  h.actions.cd('2026-12-02'); h.actions.publish(); assert.equal(h.c.state.mine.length, 1); assert.match(h.messages.at(-1), /уже сдаётся/);
});
test('Публикация требует вход, паспорт, своё место, даты и согласия', () => {
  const h = setup(); h.actions.publish(); assert.match(h.messages.at(-1), /войдите/);
  const u = h.login(); u.pid = null; h.actions.publish(); assert.match(h.messages.at(-1), /паспорт/);
  u.pid = 'masked'; u.owner.place = '999'; h.actions.publish(); assert.match(h.messages.at(-1), /место в аккаунте/);
  u.owner.place = '1'; h.actions.publish(); assert.match(h.messages.at(-1), /Выберите даты/);
  h.actions.cd('2026-12-01'); h.consent('Примите условия'); h.actions.publish(); assert.equal(h.c.state.mine.length, 0);
});
test('Бронь не открывается для гостя, своего или исчезнувшего объявления', () => {
  const h = setup(); h.listing(); h.actions.book('9'); assert.match(h.messages.at(-1), /войдите/);
  h.login(); h.actions.book('missing'); assert.match(h.messages.at(-1), /недоступно/);
  h.c.DISTRICT.listings[0].mine = true; h.actions.book('9'); assert.match(h.messages.at(-1), /ваше место/);
});
test('Цена брони и ограничения количества сохраняются для каждого формата', () => {
  const h = setup(); h.login(); h.listing({ day: 15, month: 180, free: true }); h.actions.book('9');
  for (const [fmt, max, rate] of [['hour', 12, 3.5], ['day', 14, 15], ['month', 1, 180], ['free', 14, 0]]) {
    h.actions.bf(fmt); h.c.bk.qty = 99; h.c.bookingHtml(); assert.equal(h.c.bk.qty, max); assert.equal(h.c.bk.total, max * rate);
    h.c.bk.qty = -1; h.c.bookingHtml(); assert.equal(h.c.bk.qty, 1);
  }
});
test('Запрос брони требует дату, подпись и согласия, затем создаёт событие с PNG', () => {
  const h = setup(); h.login(); h.listing(); h.actions.book('9'); h.consent('Согласие'); h.actions.send(); assert.equal(h.c.state.bookings.length, 0);
  h.consent(''); h.c.bk.date = ''; h.actions.send(); assert.match(h.messages.at(-1), /дату/);
  h.c.bk.date = '2026-12-01'; h.actions.send(); assert.match(h.messages.at(-1), /подпись/);
  h.c.bk.sig = 'data:image/png;base64,dGVzdA=='; h.actions.send(); assert.equal(h.c.state.bookings.length, 1);
  assert.equal(h.emitted.find(e => e.type === 'mesto:book').detail.signature, h.c.bk.sig);
});
test('Исчезнувшее объявление и отсутствие тарифа показывают сообщение вместо падения', () => {
  const h = setup(); h.login(); h.listing(); h.actions.book('9'); h.c.DISTRICT.listings = [];
  assert.match(h.c.bookingHtml(), /недоступно/); h.c.state.bookings.push({ id: 'b', listing: '9', status: 'request', total: 0 });
  assert.match(h.c.rentView(), /недоступно/); assert.match(h.c.agreementHtml(h.c.state.bookings[0]), /недоступно/);
  const l = h.listing({ hour: undefined }); assert.match(h.c.bookingHtml(), /не указана цена/); assert.deepEqual(clone(h.c.mainPrice(l)), ['Цена не указана', '']);
});
test('Фильтры времени, зарядки, бесплатных мест и зоны работают совместно', () => {
  const h = setup(); h.listing({ title: 'Первое', free: true, ev: true }); h.listing({ id: '10', title: 'Второе', zone: 'z2', avail: ['weekend'] });
  Object.assign(h.c.state, { when: 'today', fFree: true, fEv: true, zoneFilter: 'z1' }); const html = h.c.rentView();
  assert.ok(html.includes('Первое')); assert.ok(!html.includes('Второе'));
  h.actions.flt('user'); assert.equal(h.c.state.user, null);
});
test('Объявление и договор экранируют тексты и атрибут подписи', () => {
  const h = setup(); h.login(); const l = h.listing({ title: '<script>x</script>', whenText: '<img src=x>', rating: '<svg>' });
  const html = h.c.card(l); assert.ok(!html.includes('<script>')); assert.ok(!html.includes('<img src=x>')); assert.ok(html.includes('&lt;svg&gt;'));
  const agreement = h.c.agreementHtml({ listing: '9', when: '<time>', qtyText: '<qty>', total: 1, sig: 'x" onerror="bad', createdAt: '<created>' });
  assert.ok(!agreement.includes('src="x" onerror=')); assert.ok(agreement.includes('&lt;time&gt;'));
});
test('Ответ владельца сохраняет двоеточие в ID и отклоняет неизвестное действие', () => {
  const h = setup(); h.c.state.incoming = [{ id: 'b:9', status: 'request' }]; h.actions.ans('ok:b:9');
  assert.equal(h.c.state.incoming[0].status, 'confirmed'); assert.equal(h.emitted.at(-1).detail.id, 'b:9');
  const count = h.emitted.length; h.actions.ans('bad:b:9'); assert.equal(h.emitted.length, count);
});

test('Устаревший spotId не заменяется единственным местом с тем же номером', () => {
  const h = setup({ api: { listings: true } });
  h.login();
  h.c.zone('z2').bays.length = 0;
  assert.equal(h.c.ownBay(), null);
  assert.match(h.c.VIEWS.offer(), /заново выберите место/);
  h.c.state.user.owner.spotId = null;
  assert.equal(h.c.ownBay().b.id, 'stable-a');
});

test('Возврат в аккаунт обновляет объявления, при отказе сохраняет предыдущие', async () => {
  let failing = false;
  const h = setup({ api: { listings: true }, respond: () => failing
    ? { httpStatus: 503, message: 'Сервер недоступен' }
    : [responseListing({ mine: true })] });
  h.login();
  h.c.state.tab = 'account';
  h.fire('tab', 'account');
  h.fire('tab', 'account');
  assert.equal(h.requests.length, 1);
  assert.equal(h.c.LISTINGS_API.status(), 'loading');
  await flush();
  assert.equal(h.c.state.mine[0].id, '9');
  failing = true;
  h.fire('tab', 'account');
  await flush();
  assert.equal(h.c.LISTINGS_API.status(), 'error');
  assert.equal(h.c.state.mine[0].id, '9');
});

test('Сетевой сбой после публикации сверяется со списком сервера', async () => {
  const h = setup({ api: { listings: true }, respond: req => {
    if (req.method === 'POST') throw new Error('test network failure');
    return [responseListing({ mine: true, spot_id: 'stable-b' })];
  } });
  h.login();
  h.c.state.tab = 'offer';
  h.c.offer.from = h.c.offerToday();
  h.actions.publish();
  await flush();
  assert.deepEqual(h.requests.map(r => r.method), ['POST', 'GET']);
  assert.equal(h.c.state.mine[0].id, '9');
  assert.equal(h.c.state.tab, 'rent');
});

test('Ответ предыдущего аккаунта не завершает новую публикацию и не очищает её форму', async () => {
  const resolve = [];
  const h = setup({ api: { listings: true }, respond: () => new Promise(done => resolve.push(done)) });
  h.login();
  h.c.state.tab = 'offer';
  h.c.offer.from = h.c.offerToday();
  h.actions.publish();
  h.actions.publish();
  assert.equal(resolve.length, 1);
  h.c.state.user = null;
  h.fire('logout');
  h.login().id = 2;
  h.c.offer.from = h.c.offerToday();
  h.c.offer.hp = '8,50';
  h.actions.publish();
  resolve[0](responseListing({ mine: true, spot_id: 'stable-b' }));
  await flush();
  assert.equal(h.c.state.tab, 'offer');
  assert.equal(h.c.state.mine.length, 0);
  assert.equal(h.c.offer.hp, '8,50');
  assert.equal(h.c.offer.from, h.c.offerToday());
  h.actions.publish();
  assert.equal(resolve.length, 2);
  resolve[1]({ httpStatus: 400, message: 'Проверьте цену' });
  await flush();
  assert.match(h.c.VIEWS.offer(), /Опубликовать/);
  assert.equal(h.c.offer.hp, '8,50');
});
