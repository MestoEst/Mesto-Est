const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { parkingMapUrl, legacyPageUrl, legacyPageTab, allowLegacyNavigation, routeFromMessage, routeBridge, canFinishNavigation } = require(process.env.MESTO_TEST_BUILD + '/features/map/navigation.js');
const { nativeTabPath, tabFromPath } = require(process.env.MESTO_TEST_BUILD + '/tabs.js');
const origin = 'https://demo.example.org';
const map = parkingMapUrl(origin);
test('loads embedded pages on one configured HTTPS server', () => {
  assert.equal(map, origin + '/map?mobile=1&map=flat');
  for (const tab of ['rent','offer','account']) assert.equal(legacyPageUrl(origin,tab), origin+'/'+tab+'?mobile=1');
  for (const raw of [undefined, 'http://demo.example.org', 'https://example.invalid', origin+'/other']) assert.throws(() => parkingMapUrl(raw));
});
test('allows only known embedded pages and authorized server document route', () => {
  for (const [url,tab] of [[map,'index'],[origin+'/rent?mobile=1','rent'],[origin+'/offer?mobile=1','offer'],[origin+'/login?mobile=1','account'],[origin+'/register?mobile=1','account'],[origin+'/account?mobile=1','account'],[origin+'/docs/privacy?mobile=1','account'],[origin+'/bookings/17/agreement/','account']]) {
    assert.equal(allowLegacyNavigation(url,map),true); assert.equal(legacyPageTab(url,map),tab);
  }
  for (const url of ['https://evil.example.org/map?mobile=1', origin+'/login', origin+'/admin/?mobile=1', origin+'/api/me/?mobile=1', origin+'/map?mobile=0', origin+'/map?mobile=1&mobile=1', origin+'/map?mobile=1&edit=1', 'http://demo.example.org/map?mobile=1', 'file:///map', 'javascript:alert(1)', 'https://demo.example.org.evil.test/map?mobile=1', 'https://user:pass@demo.example.org/map?mobile=1', 'bad']) assert.equal(allowLegacyNavigation(url,map),false,url);
});
test('route messages are allowlisted and contain no identity or privileged action', () => {
  const msg = path => JSON.stringify({kind:'mesto-route',path});
  assert.equal(routeFromMessage(msg('/login?mobile=1'),map,map),'account');
  assert.equal(routeFromMessage(msg('/rent?mobile=1&map=flat'),map,map),'rent');
  for (const raw of [msg('//evil.example.org/map?mobile=1'),msg('/admin/?mobile=1'),msg('/map?mobile=0'),JSON.stringify({kind:'mesto-route',path:'/login?mobile=1',token:'secret'}),JSON.stringify({kind:'logout',path:'/account?mobile=1'}),'bad','x'.repeat(513)]) assert.equal(routeFromMessage(raw,map,map),null);
  assert.equal(routeFromMessage(msg('/login?mobile=1'),'https://evil.example.org/map?mobile=1',map),null);
});
test('read-only history bridge reports route changes once and does not expose credentials', () => {
  const messages = [], listeners = {};
  const location = { origin, pathname:'/map', search:'?mobile=1&map=flat' };
  const context = {location, history:{pushState(_s,_t,url){const next=new URL(url,origin);location.pathname=next.pathname;location.search=next.search;}, replaceState(_s,_t,url){const next=new URL(url,origin);location.pathname=next.pathname;location.search=next.search;}}, window:{ReactNativeWebView:{postMessage:value=>messages.push(JSON.parse(value))},addEventListener:(name,fn)=>listeners[name]=fn}};
  context.window.top=context.window;
  vm.runInNewContext(routeBridge(map),context);
  vm.runInNewContext(routeBridge(map),context);
  context.history.pushState(null,'','/login?mobile=1');
  assert.deepEqual(messages.map(x=>x.path),['/map?mobile=1&map=flat','/map?mobile=1&map=flat','/login?mobile=1']);
  assert.deepEqual(Object.keys(messages[2]).sort(),['kind','path']);
  listeners.popstate(); assert.equal(messages.length,4);
  location.origin='https://evil.example.org'; vm.runInNewContext(routeBridge(map),context); assert.equal(messages.length,4);
});
test('native route mapping and guarded offer login redirect', () => {
  for(const tab of ['index','rent','offer','account']) assert.equal(tabFromPath(nativeTabPath(tab)),tab);
  assert.equal(canFinishNavigation('offer','account'),true);
  assert.equal(canFinishNavigation('rent','account'),false);
  assert.equal(canFinishNavigation(null,'account'),true);
});

test('navigation attempt markers reject stale page loads and route messages', () => {
  const { isCurrentNavigation } = require(process.env.MESTO_TEST_BUILD + '/features/map/navigation.js');
  const old = legacyPageUrl(origin, 'rent', 1);
  const current = legacyPageUrl(origin, 'account', 2);
  const login = origin + '/login?mobile=1&nav=2';
  const msg = path => JSON.stringify({kind:'mesto-route',path});
  assert.equal(isCurrentNavigation(old,current),false);
  assert.equal(isCurrentNavigation(login,current),true);
  assert.equal(isCurrentNavigation(origin+'/account?mobile=1',current),false);
  assert.equal(routeFromMessage(msg('/rent?mobile=1&nav=1'),old,current),null);
  assert.equal(routeFromMessage(msg('/rent?mobile=1&nav=1'),current,current),null);
  assert.equal(routeFromMessage(msg('/login?mobile=1&nav=2'),current,current),'account');
  for(const nav of [0,-1,1.2,Infinity,Number.MAX_SAFE_INTEGER+1]) assert.throws(() => legacyPageUrl(origin,'index',nav));
  for(const nav of ['0','01','-1','1.2','9007199254740992','1&nav=2']) assert.equal(allowLegacyNavigation(origin+'/map?mobile=1&nav='+nav,current),false);
});
test('unmarked agreement route cannot finish a pending native navigation', () => {
  const { isCurrentNavigation } = require(process.env.MESTO_TEST_BUILD + '/features/map/navigation.js');
  const current = legacyPageUrl(origin,'account',3);
  const agreement = origin+'/bookings/17/agreement/';
  assert.equal(isCurrentNavigation(agreement,current),false);
  assert.equal(isCurrentNavigation(agreement,current,true),true);
  assert.equal(isCurrentNavigation('https://evil.example.org/bookings/17/agreement/',current,true),false);
});
