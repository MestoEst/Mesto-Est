"use strict";
/* Место есть: ядро интерфейса. Вкладки, отрисовка, события, модальное окно, подсказка (toast).
   Остальное лежит в модулях и подключается к ядру тремя способами:
     VIEWS.<вкладка> = функция              какую страницу показывать
     act('имя', fn)                         что делать при клике на [data-a="имя"]; fn(значение data-v, элемент)
     onChange('id', fn) / onInput('id', fn) что делать, когда поле с этим id изменилось
   Подключается после core/util.js и core/state.js, до модулей из features/ и auth/. */
function requiredElement(selector) {
    var element = $(selector);
    if (!element)
        throw new Error('Не найден обязательный элемент страницы: ' + selector);
    return element;
}
var main = requiredElement('#main');
var VIEWS = {};
var TABS = [['map', 'Карта', 'pin'], ['rent', 'Аренда', 'cal'], ['offer', 'Сдать', 'plus'], ['account', 'Аккаунт', 'user']];
/* реестры обработчиков: модули добавляют свои, ядро только вызывает */
var ACT = Object.create(null);
var CHG = Object.create(null);
var INP = Object.create(null);
function act(name, fn) { ACT[name] = fn; }
function onChange(id, fn) { CHG[id] = fn; }
function onInput(id, fn) { INP[id] = fn; }
/* «Сдать» доступно только вошедшим в аккаунт: гостю вкладки нет, а прямой адрес /offer ведёт на вход.
   Пока не узнали, есть ли сессия (ROUTER.ready), гостя не трогаем: вкладка покажет «Проверяем вход». */
function visibleTabs() { return TABS.filter(function (t) { return t[0] !== 'offer' || !!state.user; }); }
function guardTab() {
    if (state.tab === 'offer' && !state.user && ROUTER.ready) {
        state.tab = 'account';
        state.authMode = 'login';
        state.gate = 'Чтобы сдать место, войдите в аккаунт';
    }
}
function render(top, route) {
    guardTab();
    var view = VIEWS[state.tab];
    if (!view)
        throw new Error('Не подключён раздел: ' + state.tab);
    var sc = main.scrollTop;
    main.className = state.tab === 'map' ? 'mapmain' : '';
    main.innerHTML = state.tab === 'map' ? view() : '<div class="narrow' + (state.tab === 'offer' ? ' cols' : '') + (state.tab === 'account' ? ' acc' : '') + '">' + view() + '</div>';
    main.scrollTop = top ? 0 : sc;
    if (state.tab === 'map')
        mapAttachOrPlaceholder();
    requiredElement('#nav').innerHTML = visibleTabs().map(function (t) { return '<button type="button" role="tab"' + A('tab', t[0]) + ' aria-selected="' + (state.tab === t[0]) + '" aria-label="' + t[1] + '">' + ic(t[2]) + '<span>' + t[1] + '</span></button>'; }).join('');
    syncUrl(route);
}
/* ---------- адреса страниц (History API) ----------
   Каждый раздел живёт на своём адресе: /map, /rent, /offer, /account, /login, /register, /docs/<документ>.
   Приложение по-прежнему одно (состояние: брони, места, пользователь хранится в памяти страницы), поэтому переходы
   между разделами идут без перезагрузки, а адрес в строке меняется. Прямые ссылки и кнопки «назад/вперёд» работают.
   Django отдаёт ту же страницу на все эти адреса (main/urls.py). Работает по умолчанию при открытии через http(s); отключается флагом router: false;
   при открытии index.html без Django (Live Server) стоит router: 'hash' и адреса вида #/map; при file:// адреса не трогаются. */
var ROUTER = { on: false, tab: null, ready: false, navigated: false };
var PAGE_TITLES = { map: 'Карта', rent: 'Аренда', offer: 'Сдать место', account: 'Аккаунт', login: 'Вход', register: 'Регистрация' };
function routerOn() { return (window.MESTO_CONFIG || {}).router !== false && /^https?:$/.test(location.protocol) && !!(window.history && history.pushState); }
/* router: true (Django) — адреса вида /map; router: 'hash' (index.html без Django, Live Server) — адреса вида #/map, перезагрузка не даёт 404 */
function routerHash() { return (window.MESTO_CONFIG || {}).router === 'hash'; }
function curPath() { return (routerHash() ? location.hash.replace(/^#/, '') : location.pathname).replace(/\/+$/, '') || '/'; }
function urlFor(want) { return routerHash() ? location.pathname + location.search + '#' + want : want + location.search; }
function pathFor() {
    if (state.tab === 'account')
        return state.user ? '/account' : (state.authMode === 'login' ? '/login' : '/register');
    if (state.tab === 'docs')
        return '/docs/' + state.doc;
    return '/' + state.tab;
}
function titleFor() {
    var t;
    if (state.tab === 'docs') {
        var doc = typeof DOCS !== 'undefined' ? DOCS[state.doc] : undefined;
        t = doc ? doc[0] : 'Документ';
    }
    else if (state.tab === 'account')
        t = state.user ? 'Аккаунт' : (state.authMode === 'login' ? PAGE_TITLES.login : PAGE_TITLES.register);
    else
        t = PAGE_TITLES[state.tab];
    return t ? t + ' · Место есть' : 'Место есть';
}
/* адрес в строке → состояние приложения */
function readPath() {
    var p = curPath(), m;
    state.gate = '';
    state.zoneFilter = '';
    if (p === '/login') {
        state.tab = 'account';
        state.authMode = 'login';
    }
    else if (p === '/register') {
        state.tab = 'account';
        state.authMode = 'new';
    }
    else if (p === '/account') {
        state.tab = 'account';
        if (!state.user)
            state.authMode = 'login';
    }
    else if (p === '/rent' || p === '/offer') {
        state.tab = p === '/rent' ? 'rent' : 'offer';
    }
    else if ((m = p.match(/^\/docs\/([a-z]+)$/)) && typeof DOCS !== 'undefined' && Object.prototype.hasOwnProperty.call(DOCS, m[1]) && DOCS[m[1]]) {
        state.tab = 'docs';
        state.doc = m[1];
    }
    else
        state.tab = 'map';
}
/* состояние приложения → адрес в строке */
function syncUrl(fromRoute) {
    if (!ROUTER.on)
        return;
    document.title = titleFor();
    if (state.tab === 'account' && !ROUTER.ready)
        return; /* пока не узнали, вошёл ли человек, адрес аккаунта не меняем */
    var want = pathFor(), cur = curPath();
    if (cur !== want) {
        if (!fromRoute && ROUTER.tab !== state.tab) {
            history.pushState(null, '', urlFor(want));
            ROUTER.navigated = true;
        }
        else
            history.replaceState(null, '', urlFor(want));
    }
    ROUTER.tab = state.tab;
}
window.addEventListener('popstate', function () {
    if (!ROUTER.on)
        return;
    const previous = state.tab;
    readPath();
    ROUTER.tab = state.tab;
    closeModal();
    render(true, true);
    if (previous !== state.tab)
        emit('tab', state.tab);
});
document.addEventListener('mesto:session', function () {
    ROUTER.ready = true;
    if (state.tab === 'offer' && !state.user)
        render(true);
    else
        syncUrl();
});
function themeSeg() { requiredElement('#themeseg').innerHTML = [['light', 'Светлый'], ['dark', 'Тёмный']].map(function (t) { return '<button type="button"' + A('theme', t[0]) + ' aria-pressed="' + (state.theme === t[0]) + '">' + t[1] + '</button>'; }).join(''); }
/* ---------- модальное окно и подсказка ---------- */
function openModal(html) { requiredElement('#msheet').innerHTML = html; requiredElement('#modal').hidden = false; var f = requiredElement('#msheet').querySelector('button,select,input'); if (f)
    f.focus(); }
function closeModal() { requiredElement('#modal').hidden = true; }
var toastT;
function toast(m) { var t = requiredElement('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, 2800); }
act('tab', function (v) { if (v !== 'map' && v !== 'rent' && v !== 'offer' && v !== 'account' && v !== 'docs')
    return; state.tab = v; if (v !== 'account')
    state.gate = ''; if (v !== 'rent')
    state.zoneFilter = ''; render(true); emit('tab', v); });
act('theme', function (v) { if (v !== 'light' && v !== 'dark')
    return; state.theme = v; document.documentElement.setAttribute('data-theme', v); themeSeg(); });
act('close', closeModal);
/* ---------- события: ядро только находит обработчик ---------- */
document.addEventListener('click', function (e) {
    if (!(e.target instanceof Element))
        return;
    var t = e.target.closest('[data-a]');
    if (!t || (t instanceof HTMLButtonElement && t.disabled) || (t instanceof HTMLInputElement && t.disabled))
        return;
    var f = ACT[t.getAttribute('data-a') || ''];
    if (f)
        f(t.getAttribute('data-v'), t);
});
document.addEventListener('change', function (e) { var t = e.target; if (!isFormControl(t))
    return; var f = CHG[t.id]; if (f)
    f(t, e); });
document.addEventListener('input', function (e) { var t = e.target; if (!isFormControl(t))
    return; var f = INP[t.id]; if (f)
    f(t.value, e); });
function isFormControl(target) {
    return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;
}
document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !requiredElement('#modal').hidden) {
        closeModal();
        return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLElement && e.target.classList.contains('zone')) {
        e.preventDefault();
        var id = e.target.getAttribute('data-v');
        if (id) {
            state.sel = id;
            render();
        }
    }
});
requiredElement('#modal').addEventListener('click', function (e) { if (e.target instanceof HTMLElement && e.target.id === 'modal')
    closeModal(); });
document.addEventListener('DOMContentLoaded', function () {
    document.documentElement.setAttribute('data-theme', state.theme);
    themeSeg();
    ROUTER.on = routerOn();
    if (ROUTER.on) {
        readPath();
        ROUTER.tab = state.tab;
    }
    render(true);
    emit('ready'); /* после первой отрисовки: api/ и auth/ начинают говорить с сервером */
});
