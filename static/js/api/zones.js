"use strict";
/** Загрузка парковочных мест, обновление статусов и отправка отметок. */
(function () {
    // Этот модуль сам добавляет свойства MestoZonesApi к общему клиенту.
    const api = API;
    const { on, ev, soft, say, repaint } = api;
    function mapMark(mark) {
        const date = new Date(mark.at);
        const weekday = date.getDay();
        return {
            sid: mark.id,
            srv: true,
            zone: mark.zone,
            kind: mark.kind,
            hour: date.getHours(),
            day: weekday === 0 || weekday === 6 ? 'we' : 'wd',
            time: pad(date.getHours()) + ':' + pad(date.getMinutes())
        };
    }
    function loadZones() {
        api.get('/api/zones/').then(list => {
            const by = {};
            (list || []).forEach(zone => { by[zone.id] = zone; });
            ZS.forEach(zone => {
                const serverZone = by[zone.id];
                zone.usual = (serverZone && serverZone.usual) || null;
            });
            repaint();
        }).catch(soft);
    }
    function pollMarks() {
        api.get('/api/marks/?minutes=180').then(list => {
            const serverMarks = (list || []).map(mapMark);
            const have = {};
            serverMarks.forEach(mark => { have[mark.sid] = mark; });
            const keep = state.marks.filter(mark => !mark.sid && !mark.srv);
            const latest = state.last && state.last.sid ? have[state.last.sid] : undefined;
            if (latest)
                state.last = latest;
            state.marks = keep.concat(serverMarks);
            repaint();
        }).catch(soft);
    }
    function findBay(id) {
        let found = null;
        ZS.forEach(zone => {
            zone.bays.forEach((bay, index) => {
                if (bay.id === id)
                    found = { z: zone, b: bay, k: index };
            });
        });
        return found;
    }
    api.spotPending = false;
    function sendSpot(mark, occupied) {
        if (typeof occupied !== 'boolean') {
            return Promise.reject(new Error('Неизвестный прежний статус нельзя восстановить этой командой'));
        }
        if (!findBay(mark.spotId)) {
            return Promise.reject(new Error('Место отсутствует в текущем наборе'));
        }
        api.spotPending = true;
        return api.post('/api/spots/' + encodeURIComponent(mark.spotId) + '/status/', {
            is_occupied: occupied
        }).finally(() => { api.spotPending = false; });
    }
    api.loadSpots = function () {
        if (api.spotPending)
            return Promise.resolve();
        SPOT_DATA.status = 'loading';
        SPOT_DATA.error = '';
        render();
        return api.get('/api/spots/').then(data => {
            // Внешний JSON проверяется существующей функцией до публикации данных карты.
            applyCanonical(data);
            state.over = {};
            state.spot = null;
            if (!ZS.some(zone => zone.id === state.sel))
                state.sel = defSel();
            if (MAP.reset)
                MAP.reset();
            SPOT_DATA.status = 'ready';
            render();
        }).catch((error) => {
            SPOT_DATA.status = 'error';
            const message = error !== null && typeof error === 'object' && 'message' in error
                ? error.message : undefined;
            SPOT_DATA.error = message ? String(message) : 'Ошибка связи с сервером';
            render();
        });
    };
    api.refreshStatuses = function () {
        if (api.spotPending || document.hidden || state.tab !== 'map' || state.edit) {
            return Promise.resolve();
        }
        return api.get('/api/spots/').then(data => {
            if (api.spotPending)
                return;
            let changed = false;
            ((data && data.features) || []).forEach(feature => {
                const properties = feature.properties || {};
                const match = findBay(properties.id || properties.code);
                if (!match)
                    return;
                // Совместимость с текущим интерфейсом: только true означает «занято».
                const busy = properties.is_occupied === true;
                if ((match.b.isOccupied === true) !== busy) {
                    match.b.isOccupied = busy;
                    changed = true;
                }
            });
            if (changed)
                repaint();
        }).catch(soft);
    };
    ev('mark', detail => {
        const mark = detail.mark;
        if (!mark || !mark.sp)
            return;
        sendSpot(mark, mark.kind === 'busy').then(() => {
            const match = findBay(mark.spotId);
            if (match)
                match.b.isOccupied = mark.kind === 'busy';
            toast('Отметка сохранена');
            repaint();
        }).catch((error) => {
            const match = findBay(mark.spotId);
            if (match)
                SPOTS.setBay(match.z, match.k, mark.prevBusy, 'server');
            if (state.last === mark)
                state.last = null;
            if (typeof BONUS !== 'undefined')
                BONUS.revoke(mark);
            state.helped = Math.max(0, state.helped - 1);
            repaint();
            say(error);
        });
    });
    ev('unmark', detail => {
        const mark = detail.mark;
        if (!mark || !mark.sp)
            return;
        sendSpot(mark, mark.prevBusy).then(() => {
            const match = findBay(mark.spotId);
            if (match)
                match.b.isOccupied = mark.prevBusy;
            repaint();
        }).catch((error) => {
            const match = findBay(mark.spotId);
            if (match)
                SPOTS.setBay(match.z, match.k, mark.kind === 'busy', 'server');
            repaint();
            say(error);
        });
    });
    ev('ready', () => {
        api.loadSpots();
        setInterval(api.refreshStatuses, 20000);
        if (on('zones'))
            loadZones();
        if (on('marks')) {
            pollMarks();
            setInterval(() => {
                if (!document.hidden && state.tab === 'map')
                    pollMarks();
            }, 30000);
        }
    });
    ev('mark', detail => {
        const mark = detail.mark;
        if (!mark || mark.sp || !on('marks'))
            return;
        const gps = detail.gps || {};
        api.post('/api/zones/' + encodeURIComponent(mark.zone) + '/marks/', {
            kind: mark.kind, lat: gps.lat, lng: gps.lng, accuracy: gps.acc
        }).then(reply => {
            if (!reply)
                throw new Error('Сервер не подтвердил отметку');
            mark.sid = reply.id;
        }).catch((error) => {
            const index = state.marks.indexOf(mark);
            if (index >= 0)
                state.marks.splice(index, 1);
            state.helped = Math.max(0, state.helped - 1);
            if (state.last === mark)
                state.last = null;
            repaint();
            say(error);
        });
    });
    ev('unmark', detail => {
        const mark = detail.mark;
        if (!on('marks') || !mark || mark.sp)
            return;
        const remove = () => {
            if (mark.sid) {
                api.del('/api/zones/' + encodeURIComponent(mark.zone) + '/marks/' + mark.sid + '/').catch(soft);
            }
        };
        if (mark.sid)
            remove();
        else
            setTimeout(remove, 800);
    });
})();
