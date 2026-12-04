const { test } = require('node:test');
const assert = require('node:assert/strict');
const { theme } = require(process.env.MESTO_TEST_BUILD + '/theme.js');
const { tabs, tabFor } = require(process.env.MESTO_TEST_BUILD + '/tabs.js');
test('mobile light palette matches the existing web theme', () => {
  assert.deepEqual([theme.background,theme.surface,theme.ink,theme.muted,theme.line,theme.accent,theme.land,theme.navInactive],['#FFFFFF','#F3F3F0','#0E100D','#6A6E65','#E6E6E1','#C9F54E','#EFEDE6','#B9BDB2']);
});
test('four original tabs have unique routes and icons', () => {
  assert.deepEqual(tabs.map(t=>t.label),['Карта','Аренда','Сдать','Аккаунт']);
  assert.equal(new Set(tabs.map(t=>t.name)).size,4);
  assert.equal(new Set(tabs.map(t=>t.icon)).size,4);
  assert.equal(tabFor('index').icon,'pin');
  assert.equal(tabFor('unknown'),undefined);
});
