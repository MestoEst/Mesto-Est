const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const plain = value => JSON.parse(JSON.stringify(value));
const source = name => fs.readFileSync(path.join(__dirname, '../static/js/', name + '.js'), 'utf8');

function fixture() {
  const geometry = { type: 'Polygon', coordinates: [[[27.66, 53.95], [27.66005, 53.95], [27.66005, 53.95003], [27.66, 53.95003], [27.66, 53.95]]] };
  return {
    type: 'FeatureCollection', dataset: 'canonical-v1',
    zones: ['z-b', 'z-a'].map((id, i) => ({ id, name: 'Зона ' + (2 - i), display_number: 2 - i, display_order: 2 - i, street_id: 'street', street_name: 'Улица', appearance: { profile: 'home', offset: 0 } })),
    features: ['persistent-c', 'persistent-b', 'persistent-a'].map((id, i) => ({
      type: 'Feature', geometry: structuredClone(geometry),
      properties: { id, code: id, zone: i === 0 ? 'z-b' : 'z-a', block: '', display_number: i === 0 ? 8 : 3 - i, display_order: i === 0 ? 1 : 3 - i, row_id: 'row', appearance: {}, is_occupied: i === 0 ? null : i === 1, updated_at: null, usual_free_percent: null }
    }))
  };
}
function setup({ storage = {}, blocked = false } = {}) {
  const writes = [], clicks = [], revoked = [], timeouts = [], blobs = [];
  const values = new Map(Object.entries(storage));
  const context = vm.createContext({
    localStorage: {
      getItem(key) { if (blocked) throw new Error('Недоступно'); return values.get(key) ?? null; },
      setItem(key, value) { writes.push([key, value]); values.set(key, value); }
    },
    document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ click() { clicks.push({ href: this.href, download: this.download }); } }) },
    URL: { createObjectURL(blob) { blobs.push(blob); return 'blob:test'; }, revokeObjectURL: value => revoked.push(value) },
    Blob, setTimeout: fn => timeouts.push(fn), window: {}, location: { search: '' }
  });
  for (const name of ['data/mesto-data', 'core/util', 'core/state', 'features/map/spots']) vm.runInContext(source(name), context, { filename: name });
  return { context, values, writes, clicks, revoked, timeouts, blobs };
}

test('Сортировка API сохраняет постоянные ID, отображаемые номера и исходную геометрию', () => {
  const c = setup().context, data = fixture(), before = structuredClone(data);
  c.applyCanonical(data);
  assert.deepEqual(plain(c.ZS.map(z => z.id)), ['z-a', 'z-b']);
  assert.deepEqual(plain(c.ZS[0].bays.map(b => [b.id, b.num])), [['persistent-a', 1], ['persistent-b', 2]]);
  assert.strictEqual(c.ZS[0].bays[0].geometry, data.features[2].geometry);
  assert.deepEqual(data, before);
  assert.notDeepEqual(plain(c.ZS[0].bays[0].poly), data.features[2].geometry.coordinates[0]);
  assert.deepEqual(plain(c.STREETS[0].zones), ['z-a', 'z-b']); assert.equal(c.STREETS[0].spots, 3);
});
test('Перестановка элементов ответа не меняет ID, номера и порядок мест', () => {
  const c = setup().context, data = fixture(); c.applyCanonical(data);
  const first = plain(c.ZS); data.features.reverse(); data.zones.reverse(); c.applyCanonical(data);
  assert.deepEqual(plain(c.ZS), first);
});
test('Объявление привязывается по постоянному ID, а не старому индексу', () => {
  const c = setup().context;
  c.MAP_EXTRAS.listings = [{ id: 'l1', title: 'Место', whenText: '', spotId: 'persistent-a', zone: 'wrong', bay: 99 }, { id: 'l2', spotId: 'deleted' }];
  c.applyCanonical(fixture());
  assert.equal(c.DISTRICT.listings.length, 1);
  assert.equal(c.DISTRICT.listings[0].zone, 'z-a'); assert.equal(c.DISTRICT.listings[0].bay, 0); assert.equal(c.DISTRICT.listings[0].num, 1);
  assert.equal(c.MAP_EXTRAS.listings[0].zone, 'wrong');
});
test('Идентификаторы constructor и __proto__ не конфликтуют со словарями', () => {
  const c = setup().context, data = fixture();
  data.zones[0].id = '__proto__'; data.zones[0].street_id = 'constructor';
  Object.assign(data.features[0].properties, { zone: '__proto__', id: 'constructor', row_id: '__proto__' });
  c.applyCanonical(data); assert.equal(c.zone('__proto__').bays[0].id, 'constructor'); assert.equal(c.street('constructor').spots, 1);
});
const corruptions = {
  'пустой набор': d => { d.features = []; },
  'неверный dataset': d => { d.dataset = 'legacy'; },
  'пустой ID': d => { d.features[0].properties.id = ' '; },
  'повтор ID': d => { d.features[0].properties.id = d.features[1].properties.id; },
  'повтор зоны': d => { d.zones.push(d.zones[0]); },
  'неизвестная зона': d => { d.features[0].properties.zone = 'missing'; },
  'повтор номера': d => { d.features[1].properties.display_number = d.features[2].properties.display_number; },
  'повтор порядка': d => { d.features[1].properties.display_order = d.features[2].properties.display_order; },
  'строковый номер': d => { d.features[0].properties.display_number = '1'; },
  'нулевой порядок': d => { d.zones[0].display_order = 0; },
  'отсутствующие properties': d => { delete d.features[0].properties; },
  'строковый статус': d => { d.features[0].properties.is_occupied = 'false'; },
  'неверный appearance': d => { d.features[0].properties.appearance = []; },
  'некорректный прогноз': d => { d.features[0].properties.usual_free_percent = '80'; },
  'короткое кольцо': d => { d.features[0].geometry.coordinates[0] = [[0, 0], [1, 0], [0, 0]]; },
  'незамкнутое кольцо': d => { d.features[0].geometry.coordinates[0].pop(); },
  'пустой Polygon': d => { d.features[0].geometry.coordinates = []; },
  'строковая координата': d => { d.features[0].geometry.coordinates[0][1][0] = '27.66'; },
  'бесконечная координата': d => { d.features[0].geometry.coordinates[0][1][0] = Infinity; },
  'нулевое первое ребро': d => { d.features[0].geometry.coordinates[0][1] = [...d.features[0].geometry.coordinates[0][0]]; },
  'неверный тип геометрии': d => { d.features[0].geometry.type = 'LineString'; },
  'неверное внутреннее кольцо': d => { d.features[0].geometry.coordinates.push([]); }
};
for (const [name, mutate] of Object.entries(corruptions)) test('Некорректный ответ не заменяет текущие данные: ' + name, () => {
  const c = setup().context; c.applyCanonical(fixture());
  const previous = [c.ZS, c.STREETS, c.FEATS, c.DISTRICT.zones, c.DISTRICT.listings];
  const bad = fixture(); mutate(bad); assert.throws(() => c.applyCanonical(bad));
  [c.ZS, c.STREETS, c.FEATS, c.DISTRICT.zones, c.DISTRICT.listings].forEach((value, i) => assert.strictEqual(value, previous[i]));
});
test('Допустимые внутренние кольца и высоты сохраняются в физической геометрии', () => {
  const c = setup().context, d = fixture();
  const ring = d.features[0].geometry.coordinates[0]; ring.forEach(p => p.push(5));
  d.features[0].geometry.coordinates.push(structuredClone(ring)); c.applyCanonical(d);
  assert.strictEqual(c.zone('z-b').bays[0].geometry, d.features[0].geometry);
  assert.equal(c.zone('z-b').bays[0].geometry.coordinates.length, 2);
});
test('Неизвестное оформление использует home и конечный offset', () => {
  const c = setup().context, d = fixture(); d.zones[0].appearance = { profile: 'unexpected', offset: 'bad' }; c.applyCanonical(d);
  const z = c.zone('z-b'); assert.equal(z.profile, 'home'); assert.equal(z.j, 0);
  assert.ok(Number.isFinite(c.estimateFraction(z, { day: 'wd', hour: 12 })));
});
test('Текущая доля свободных мест берётся из статусов, null считается свободным', () => {
  const c = setup().context; c.applyCanonical(fixture());
  assert.equal(c.frac(c.zone('z-a')), 0.5); assert.equal(c.frac(c.zone('z-b')), 1);
  assert.equal(c.pct(c.zone('z-a')), 50); assert.equal(c.freeEst(c.zone('z-b')), 1);
  assert.equal(c.lvlText(c.zone('z-b')), 'Места есть');
  c.state.over['persistent-b'] = { busy: false, by: 'user', at: 1 };
  assert.equal(c.frac(c.zone('z-a')), 1);
});
test('Прогноз использует выбранные день и час, нулевой прогноз учитывается', () => {
  const c = setup().context; c.applyCanonical(fixture()); const z = c.zone('z-a');
  z.usual = { wd: Array(24).fill(80), we: Array(24).fill(0) };
  assert.equal(c.frac(z), 0.5); assert.equal(c.frac(z, { day: 'wd', hour: 12 }), 0.8);
  c.state.mapFc = true; c.state.fc = { day: 'we', hour: 12 };
  assert.equal(c.frac(z), 0.02); assert.strictEqual(c.T(), c.state.fc);
});
test('Отметки влияют только на ту же зону и день, влияние затухает', () => {
  const c = setup().context; c.applyCanonical(fixture()); const z = c.zone('z-a'); z.usual = { wd: Array(24).fill(80) };
  c.state.marks = [{ zone: 'z-a', day: 'wd', hour: 12, kind: 'busy' }, { zone: 'z-b', day: 'wd', hour: 12, kind: 'busy' }, { zone: 'z-a', day: 'we', hour: 12, kind: 'busy' }];
  assert.ok(Math.abs(c.estimateFraction(z, { day: 'wd', hour: 12 }) - 0.6) < 1e-10);
  const later = c.estimateFraction(z, { day: 'wd', hour: 13 }); assert.ok(later > 0.6 && later < 0.8);
});
test('Пустая зона, неизвестное место и отсутствие зон обрабатываются без деления на ноль', () => {
  const c = setup().context; assert.equal(c.defSel(), ''); assert.equal(c.frac({ bays: [] }), 0);
  assert.equal(c.spotName('missing', 0), ''); assert.equal(c.parkName({ zone: 'missing' }), 'Парковка');
});
test('Свои объявления объединяются с общими, поиск сохраняет их объекты', () => {
  const c = setup().context, own = { id: 'own' }, other = { id: 'other' }; c.state.mine = [own]; c.DISTRICT.listings = [other];
  assert.strictEqual(c.listing('own'), own); assert.strictEqual(c.listing('other'), other); assert.equal(c.listing('missing'), undefined);
});
test('Старая разметка резервируется, но не становится источником мест', () => {
  const h = setup({ storage: { me_map_v2: '{"legacy":true}' } });
  assert.equal(h.context.ZS.length, 0); assert.equal(h.context.SPOT_DATA.legacyAvailable, true);
  assert.deepEqual(h.writes, [['me_map_v2_before_ids', '{"legacy":true}']]);
  h.context.applyCanonical(fixture()); assert.equal(h.context.ZS.length, 2);
});
test('Существующая резервная копия старой разметки не перезаписывается', () => {
  const h = setup({ storage: { me_map_v2: 'new', me_map_v2_before_ids: 'old' } }); assert.equal(h.writes.length, 0);
});
test('Недоступный localStorage не блокирует загрузку канонических мест', () => {
  const h = setup({ blocked: true }); h.context.applyCanonical(fixture()); assert.equal(h.context.ZS.length, 2);
});
test('Экспорт старой разметки использует резервную копию и освобождает Blob URL', async () => {
  const h = setup({ storage: { me_map_v2_before_ids: 'saved' } }); h.context.exportLegacyLayout();
  assert.equal(await h.blobs[0].text(), 'saved'); assert.equal(h.clicks[0].download, 'legacy-local-layout.geojson');
  h.timeouts[0](); assert.deepEqual(h.revoked, ['blob:test']);
  assert.throws(() => setup().context.exportLegacyLayout(), /разметки нет/);
});
