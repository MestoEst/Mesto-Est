const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parkingMapUrl, allowMapNavigation } = require(process.env.MESTO_TEST_BUILD + '/features/map/navigation.js');
const origin = 'https://demo.example.org';
const map = parkingMapUrl(origin);
test('loads the existing map on the configured HTTPS server', () => {
  assert.equal(map, origin + '/map?map=flat');
  for (const raw of [undefined, 'http://demo.example.org', 'https://example.invalid', origin+'/other']) assert.throws(() => parkingMapUrl(raw));
});
test('allows only same-origin map navigation', () => {
  for (const url of [map, origin+'/map/', origin+'/map?map=soft']) assert.equal(allowMapNavigation(url,map), true);
  for (const url of ['https://evil.example.org/map', origin+'/login', origin+'/rent', 'http://demo.example.org/map', 'file:///map', 'javascript:alert(1)', 'https://demo.example.org.evil.test/map', 'https://user:pass@demo.example.org/map', 'bad']) assert.equal(allowMapNavigation(url,map), false);
});
