"use strict";
(function () {
    var TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    var ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
    var NATIVE_ZOOM = 19, MAX_ZOOM = 21;
    var BASEMAPS = {
        soft: { url: TILES, native: NATIVE_ZOOM, attr: ATTR, cls: 'tiles-soft' }, /* OpenStreetMap, приглушённая под цвета страницы (фильтр в mesto-map.css) */
        osm: { url: TILES, native: NATIVE_ZOOM, attr: ATTR, cls: '' } /* обычная OpenStreetMap */
    };
    /* какая подложка: адрес ?map=flat | soft | osm главнее всего; потом MESTO_CONFIG.basemap; иначе приглушённая карта OpenStreetMap.
       При открытии двойным кликом (file://) сайт плиток блокирует запросы, поэтому там сразу ровный бежевый фон, как в ролике */
    function defaultBasemap() {
        var q = /[?&]map=(flat|soft|osm)\b/.exec(location.search);
        if (q)
            return q[1];
        var c = window.MESTO_CONFIG && window.MESTO_CONFIG.basemap;
        if (c === 'flat' || c === 'soft' || c === 'osm')
            return c;
        return (location.protocol === 'file:' && !/Electron/.test(navigator.userAgent)) ? 'flat' : 'soft';
    }
    var holder = null, map = null;
    var markLayer = null, youMarker = null;
    var items = [], autoAsked = false;
    var observer = null, resizeFrame = 0, openTimers = [];
    var generation = 0;
    function ll(c) { return [c[1], c[0]]; } /* [lng,lat] -> [lat,lng] */
    function cssVar(n, d) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d; }
    /* красивые места и машинки живут в features/map/spots.js; если файл не загрузился, карта рисуется по-старому */
    function spots(fn) { try {
        if (typeof SPOTS !== 'undefined')
            return fn(SPOTS);
    }
    catch (err) {
        if (window.console)
            console.warn('[spots]', err);
    } }
    function allBounds() {
        var pts = [];
        ZS.forEach(function (z) { z.bc.forEach(function (c) { pts.push(ll(c)); }); });
        return L.latLngBounds(pts);
    }
    function padding() {
        return window.innerWidth >= 960
            ? { paddingTopLeft: [430, 30], paddingBottomRight: [30, 30] }
            : { paddingTopLeft: [16, 64], paddingBottomRight: [16, Math.min(480, (function () { var sh = document.querySelector('.sheet'); return sh ? Math.round(sh.offsetHeight + 96) : 300; })())] };
    }
    function fitAll(animate) {
        if (!map || !allBounds().isValid())
            return;
        var o = { ...padding(), maxZoom: 19 };
        if (animate)
            map.flyToBounds(allBounds(), o);
        else
            map.fitBounds(allBounds(), { ...o, animate: false });
    }
    var touched = false;
    function openSel() {
        if (touched || !map)
            return;
        map.invalidateSize({ animate: false, pan: false });
        var z0 = zone(state.sel);
        if (z0 && z0.bc && z0.bc.length)
            map.fitBounds(L.latLngBounds(z0.bc.map(ll)), L.extend({ maxZoom: 19.5, animate: false }, padding()));
    }
    function init() {
        if (!holder)
            return;
        const container = holder;
        const currentMap = map = L.map(container, { zoomControl: false, preferCanvas: true, zoomSnap: 0.5, minZoom: 15, maxZoom: MAX_ZOOM });
        /* подложка: 'soft' (приглушённая OpenStreetMap), 'osm' (обычная) или 'flat' (ровный бежевый фон, как в ролике); выбор в defaultBasemap() */
        var bm = BASEMAPS[defaultBasemap()];
        if (bm) {
            currentMap.attributionControl.setPrefix(false);
            currentMap.attributionControl.setPosition('topright');
        }
        else
            currentMap.removeControl(currentMap.attributionControl);
        fitAll(false); /* первый вид нужен ДО слоёв: с preferCanvas слои мест иначе падают (renderer ещё не готов) и вместо карты остаётся заглушка */
        if (bm)
            (function () {
                var tl = L.tileLayer(bm.url, { maxNativeZoom: bm.native, maxZoom: MAX_ZOOM, attribution: bm.attr, className: bm.cls }).addTo(currentMap);
                /* если плитки не грузятся (нет интернета, блокировка), остаётся ровный фон, без битых квадратов */
                var tOk = 0, tBad = 0;
                tl.on('tileload', function () { tOk++; });
                tl.on('tileerror', function () { if (++tBad >= 3 && !tOk && currentMap.hasLayer(tl)) {
                    currentMap.removeLayer(tl);
                    currentMap.attributionControl.remove();
                } });
            })();
        spots(function (S) { S.attach(currentMap); }); /* асфальт под зонами: слой идёт раньше мест */
        ZS.forEach(function (z) {
            z.bays.forEach(function (b, k) {
                var pts = spots(function (S) { return S.slotLatLngs(z, k); }) || b.poly.map(ll);
                var pg = L.polygon(pts, { weight: 0.6, smoothFactor: 0, lineJoin: 'round', lineCap: 'round' }).addTo(currentMap);
                pg.on('click', function () { state.sel = z.id; state.spot = b.id; state.layer = 'places'; render(); });
                items.push({ pg: pg, z: z, k: k });
            });
        });
        markLayer = L.layerGroup().addTo(currentMap);
        fitAll(false);
        map.setMaxBounds(allBounds().pad(2));
        /* открываем сразу выбранный двор: места, номера и машинки видны с первого экрана. Весь район: кнопка справа */
        openSel();
        /* размер блока карты в первые мгновения может ещё меняться (шрифты, стили, окно браузера): пока человек не трогал карту, подгоняем первый вид под итоговый размер */
        openTimers = [60, 300, 900, 2000].map(function (t) { return window.setTimeout(openSel, t); });
        window.addEventListener('load', openSel);
        if (window.ResizeObserver) {
            observer = new ResizeObserver(function () { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(openSel); });
            observer.observe(container);
        }
        ['pointerdown', 'wheel', 'keydown'].forEach(function (ev) { container.addEventListener(ev, function () { touched = true; }, true); });
        map.on('zoomend', draw);
        spots(function (S) { S.start(); });
    }
    function dot(c, fill, r, text, onClick) {
        if (!markLayer)
            return;
        var m = L.circleMarker(ll(c), { radius: r, fillColor: fill, fillOpacity: 1,
            color: cssVar('--ink', '#0E100D'), weight: 2 }).bindTooltip(text);
        if (onClick)
            m.on('click', onClick);
        m.addTo(markLayer);
    }
    function draw() {
        if (!map || !markLayer)
            return;
        const markers = markLayer;
        var cFree = cssVar('--lime', '#C9F54E'), cBusy = cssVar('--z-lo', '#171A14');
        var fade = state.layer === 'places' ? 0.92 : 0.3;
        spots(function (S) { S.colors(); });
        items.forEach(function (it) {
            var on = it.z.id === state.sel && state.layer === 'places';
            var st = spots(function (S) { return S.bayStyle(it.z, it.k, S.isFree(it.z, it.k), { fade: fade, on: on }); });
            if (!st) { /* без spots.js: простая раскраска по оценке зоны */
                var occupied = it.z.bays[it.k].isOccupied, isFree = occupied !== true;
                st = { fillColor: isFree ? cFree : cBusy, fillOpacity: fade, color: cssVar('--ink', '#0E100D'), opacity: on ? 1 : 0.35, weight: on ? 2 : 0.6 };
            }
            it.pg.setStyle(st);
            if (on && state.spot === it.z.bays[it.k].id)
                it.pg.bringToFront();
        });
        spots(function (S) { S.updateSel(); S.sync(); });
        markLayer.clearLayers();
        if (state.layer === 'streets') {
            spots(function (S) {
                S.streetPills(markers, function (st) {
                    state.sel = st.zones[0];
                    state.spot = null;
                    state.layer = 'places';
                    render();
                    focusStreet(st.id);
                });
            });
        }
        if (state.layer === 'access')
            DISTRICT.accessible.forEach(function (a) {
                dot(a.ll, a.status === 'free' ? cFree : cBusy, 11, a.name + ': ' + (a.status === 'free' ? 'свободно' : 'занято'));
            });
        if (state.layer === 'ev')
            DISTRICT.chargers.forEach(function (c) {
                dot(c.ll, c.status === 'free' ? cFree : cBusy, 11, c.name + ': ' + (c.status === 'free' ? 'свободно' : 'занято'));
            });
    }
    function focusZone(id) {
        touched = true;
        var z = zone(id);
        if (!z || !map)
            return;
        if (z.bc && z.bc.length)
            map.fitBounds(L.latLngBounds(z.bc.map(ll)), L.extend({ maxZoom: 20 }, padding()));
        else if (z.c)
            map.setView(ll(z.c), 19);
    }
    function focusStreet(id) {
        touched = true;
        var s = street(id);
        if (!s || !map)
            return;
        map.fitBounds(L.latLngBounds(s.bc.map(ll)), L.extend({ maxZoom: 19 }, padding()));
    }
    function focusSpot(zid, id) {
        var selected = zone(zid);
        var k = selected ? selected.bays.findIndex(function (b) { return b.id === id; }) : -1;
        touched = true;
        var z = zone(zid);
        if (!z || !map || !z.bays[k])
            return;
        map.fitBounds(L.latLngBounds([ll(z.bays[k].c)]), L.extend({ maxZoom: 20.5 }, padding()));
    }
    /* auto = true: тихий запрос при первом открытии карты (без сообщений и без смены вида, если человек уже двигал карту) */
    function locate(auto) {
        if (!auto)
            touched = true;
        if (!navigator.geolocation) {
            if (!auto)
                toast('Геолокация недоступна в этом браузере');
            return;
        }
        const currentMap = map, requestGeneration = generation;
        if (!currentMap)
            return;
        navigator.geolocation.getCurrentPosition(function (p) {
            if (map !== currentMap || generation !== requestGeneration)
                return;
            var lat = p.coords.latitude, lng = p.coords.longitude;
            state.gps = { lat: lat, lng: lng, acc: Math.round(p.coords.accuracy) };
            let best, bd = 60;
            for (const z of ZS)
                for (const c of z.bc) {
                    const distance = Math.hypot((c[0] - lng) * MX, (c[1] - lat) * MY);
                    if (distance < bd) {
                        bd = distance;
                        best = z;
                    }
                }
            if (best && (!auto || !touched)) {
                state.sel = best.id;
                state.spot = null;
            }
            if (youMarker)
                currentMap.removeLayer(youMarker);
            youMarker = L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }).addTo(currentMap);
            if ((!auto || !touched) && allBounds().pad(0.5).contains([lat, lng]))
                currentMap.setView([lat, lng], Math.max(currentMap.getZoom(), 19));
            else if (!auto)
                toast('Вы далеко от района');
            render();
        }, function () { if (map === currentMap && generation === requestGeneration && !auto)
            toast('Не удалось определить местоположение'); }, { enableHighAccuracy: true, timeout: 10000 });
    }
    MAP.attach = function () {
        var slot = $('#mapslot');
        if (!slot)
            return;
        var first = !holder;
        if (first) {
            holder = document.createElement('div');
            holder.className = 'mapbox';
        }
        if (!holder)
            return;
        slot.appendChild(holder); /* карта создаётся один раз, при перерисовке переносится */
        if (first) {
            try {
                init();
            }
            catch (error) {
                MAP.reset?.();
                throw error;
            }
        }
        else
            map?.invalidateSize(false);
        draw();
        if (first && !autoAsked) { /* геолокация нужна сайту: спрашиваем один раз при первом показе карты, если человек не запретил */
            autoAsked = true;
            const requestGeneration = generation;
            var ask = function () { if (generation === requestGeneration && !touched)
                locate(true); };
            if (navigator.permissions && navigator.permissions.query)
                navigator.permissions.query({ name: 'geolocation' }).then(function (r) { if (r.state !== 'denied')
                    ask(); }, ask);
            else
                ask();
        }
    };
    MAP.reset = function () {
        generation++;
        observer?.disconnect();
        observer = null;
        cancelAnimationFrame(resizeFrame);
        resizeFrame = 0;
        openTimers.forEach(clearTimeout);
        openTimers = [];
        window.removeEventListener('load', openSel);
        const currentMap = map;
        map = null;
        items = [];
        spots(S => S.detach());
        if (currentMap) {
            currentMap.off('zoomend', draw);
            // Leaflet может уже поставить Canvas-кадр в очередь до смены масштаба.
            // Даём ему завершиться перед освобождением контекста; контейнер скрыт сразу.
            requestAnimationFrame(() => {
                currentMap.eachLayer(layer => { if (layer instanceof L.Path)
                    currentMap.removeLayer(layer); });
                currentMap.remove();
            });
        }
        holder?.remove();
        holder = null;
        markLayer = null;
        youMarker = null;
        items = [];
        touched = false;
    };
    MAP.draw = draw;
    MAP.locate = locate;
    MAP.focusZone = focusZone;
    MAP.focusStreet = focusStreet;
    MAP.focusSpot = focusSpot;
    MAP.onLayer = draw;
    MAP.map = function () { return map; };
    document.addEventListener('click', function (e) {
        var t = e.target instanceof Element ? e.target.closest('[data-a]') : null;
        if (!t || !map)
            return;
        var a = t.getAttribute('data-a');
        if (a === 'fitall')
            fitAll(true);
        else if (a === 'locate')
            locate();
        else if (a === 'theme')
            setTimeout(function () { spots(function (S) { S.themeChanged(); }); draw(); }, 0);
    });
})();
