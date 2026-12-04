const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const ownerPayload = () => ({ is_owner: false, status: 'none', parking: 'other', addr: '', place: '', documents: [] });
const profile = owner => ({ id: 7, name: 'Анна', surname: 'Тест', patronymic: '', phone: '+375290000000', email: 'test@example.test', passport_set: false, owner });
const spots = {
  type: 'FeatureCollection', dataset: 'canonical-v1',
  zones: [{ id: 'zone-test', name: 'Зона 1', display_number: 1, display_order: 1, street_id: 'street-test', street_name: 'Тестовая улица', appearance: {} }],
  features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[27.66, 53.95], [27.66005, 53.95], [27.66005, 53.95003], [27.66, 53.95003], [27.66, 53.95]]] }, properties: { id: 'spot-test', code: 'spot-test', zone: 'zone-test', block: '', display_number: 1, display_order: 1, row_id: 'row-test', appearance: {}, is_occupied: false, updated_at: null, usual_free_percent: null } }]
};
async function open(browser, t, { loggedIn = false, pathname = '/register', rejectUpload = false, router = true, flags = {}, userFields = {}, ownerFields = {}, apiHandler, leaflet = false, styles = false, spotsData = spots, beforeLoad, standalone = false } = {}) {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage(), errors = [], requests = [];
  let owner = { ...ownerPayload(), ...ownerFields }, docId = 0;
  page.on('pageerror', err => errors.push(err.message));
  const mobileParams = new URL(pathname, 'http://mesto.test').searchParams.getAll('mobile');
  const mobileShell = mobileParams.length === 1 && mobileParams[0] === '1';
  let html = fs.readFileSync(path.join(root, standalone ? 'frontend/index.html' : 'frontend/templates/mesto_prototype.html'), 'utf8')
    .replace('{% load static %}', '').replace(/{% if mobile_shell %}([\s\S]*?){% endif %}/g, (_match, content) => mobileShell ? content : '').replace(/<link\b[^>]*>/g, tag => styles ? tag : '')
    .replace(/{% static '([^']+)' %}/g, '/static/$1')
    .replace(/<script src="(?:\/static|\.\.\/static)\/vendor\/leaflet\/leaflet.js"><\/script>/, tag => leaflet ? tag : '');
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname !== 'mesto.test') return route.abort();
    const p = url.pathname;
    if (p.startsWith('/static/')) {
      const file = path.resolve(root, '.' + p);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
      let body = fs.readFileSync(file, 'utf8');
      if(p === '/static/js/config/django.js') body += '\nwindow.MESTO_CONFIG.router = ' + JSON.stringify(router) + '; Object.assign(window.MESTO_CONFIG.api, ' + JSON.stringify({ listings: false, bookings: false, ...flags }) + ');';
      return route.fulfill({ contentType: p.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', body });
    }
    if (!p.startsWith('/api/')) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    requests.push({ url: p, method: req.method(), body: req.postData() });
    const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (apiHandler) {
      const custom = await apiHandler(p, req);
      if (custom !== undefined) return json(custom.body, custom.status ?? 200);
    }
    if (p === '/api/spots/') return json(spotsData);
    if (p === '/api/me/') return loggedIn ? json({ ...profile(owner), ...userFields }) : json({ error: 'Войдите' }, 401);
    if (p === '/api/auth/register/' || p === '/api/auth/login/') { loggedIn = true; return json({ ...profile(owner), ...userFields }); }
    if (p === '/api/auth/logout/') { loggedIn = false; return route.fulfill({ status: 204, body: '' }); }
    if (p === '/api/me/owner/') {
      if (req.method() === 'PUT') Object.assign(owner, req.postDataJSON());
      return json(owner);
    }
    if (p === '/api/me/owner/documents/') {
      if (rejectUpload) return json({ error: 'Тестовый отказ загрузки' }, 400);
      const body = req.postData(), kind = /name="kind"\r\n\r\n([^\r]+)/.exec(body)?.[1];
      const name = /filename="([^"]+)"/.exec(body)?.[1];
      const doc = { id: ++docId, kind, name, size: 4 };
      owner.documents = owner.documents.filter(d => d.kind !== kind).concat(doc);
      return json(doc);
    }
    if (/\/documents\/\d+\/$/.test(p)) {
      const id = Number(p.split('/').at(-2)); owner.documents = owner.documents.filter(d => d.id !== id); return json({ ok: true });
    }
    if (p === '/api/me/owner/submit/') { owner.status = 'pending'; owner.submitted_at = '26.11 12:00'; return json(owner); }
    return json({ error: 'Неожиданный тестовый адрес: ' + p }, 404);
  });
  if(beforeLoad) await page.addInitScript(beforeLoad);
  await page.goto('http://mesto.test' + pathname);
  await page.waitForFunction(() => ROUTER.ready && SPOT_DATA.status === 'ready');
  return { page, errors, requests };
}

module.exports = { open };
