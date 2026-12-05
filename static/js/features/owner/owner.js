"use strict";
/* Место есть: владелец парковочного места (статус + документы).
   Подключается ПОСЛЕ mesto-app.js. Работает и при регистрации, и позже, из вкладки «Аккаунт».
   Файлы в прототипе хранятся только в памяти страницы. В боевой версии они уходят на сервер
   (см. API.md: POST /api/me/owner/documents/). Приложение узнаёт о событиях через CustomEvent «mesto:...». */
var OWN = (function () {
    var DOC_KINDS = [
        { k: 'title', name: 'Документ на место', hint: 'Свидетельство о госрегистрации, договор или выписка из реестра недвижимости', need: true },
        { k: 'tp', name: 'Технический паспорт', hint: 'Страница с планом и номером машино-места', need: true },
        { k: 'other', name: 'Другое (по желанию)', hint: 'Например, доверенность, если сдаёте место за собственника', need: false }
    ];
    var MAX_MB = 10, OK_EXT = /\.(pdf|jpe?g|png|heic|webp)$/i;
    var STATUS = {
        none: ['Не указано', 'request'],
        draft: ['Нужны документы', 'request'],
        pending: ['На проверке', 'request'],
        verified: ['Подтверждено', 'confirmed'],
        rejected: ['Отклонено', 'declined']
    };
    var draft = fresh(), seq = 1;
    function fresh() {
        return {
            on: false,
            parking: (typeof STREETS !== 'undefined' && STREETS[0] ? STREETS[0].id : 'other'),
            addr: '',
            place: '',
            docs: [],
            status: 'none',
            sentAt: '',
            reason: ''
        };
    }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function get() {
        if (state.user) {
            if (!state.user.owner)
                state.user.owner = fresh();
            return state.user.owner;
        }
        return draft;
    }
    function has(o, k) {
        return o.docs.some(function (d) { return d.kind === k; });
    }
    /* Какие номера мест есть на улице: по данным карты */
    function streetNums(id) {
        var st = (typeof street === 'function') ? street(id) : null;
        var nums = [];
        if (!st || typeof zone !== 'function')
            return nums;
        st.zones.forEach(function (zid) {
            var z = zone(zid);
            if (z)
                z.bays.forEach(function (b) {
                    nums.push(Number(b.num));
                });
        });
        return nums.sort(function (a, b) { return a - b; });
    }
    /* Проверка номера места */
    function placeErr(o) {
        var v = String(o.place).trim(), nums;
        if (!v || o.parking === 'other')
            return '';
        nums = streetNums(o.parking);
        if (!nums.length)
            return '';
        if (nums.indexOf(Number(v)) < 0 || !/^\d+$/.test(v)) {
            return 'На этой улице нет места №' + v + '. Номера мест здесь: ' +
                (nums.length > 1 ? 'от ' + nums[0] + ' до ' + nums[nums.length - 1] : nums[0]) + '.';
        }
        if (serverOwner()) {
            const matches = (street(o.parking)?.zones || []).flatMap(id => (zone(id)?.bays || []).filter(bay => bay.num === Number(v)));
            if (o.spotId && matches.length && !matches.some(bay => bay.id === o.spotId)) {
                return 'Место изменилось. Выберите его заново на карте.';
            }
            if (!o.spotId && matches.length > 1) {
                return 'У нескольких мест такой номер. Укажите своё место на карте.';
            }
        }
        return '';
    }
    function complete(o) {
        return DOC_KINDS.every(function (d) {
            return !d.need || has(o, d.k);
        }) &&
            !!String(o.place).trim() &&
            !placeErr(o) &&
            (o.parking !== 'other' || !!String(o.addr).trim());
    }
    function size(n) {
        return n >= 1048576
            ? (n / 1048576).toFixed(1).replace('.', ',') + ' МБ'
            : Math.max(1, Math.round(n / 1024)) + ' КБ';
    }
    function emit(name, detail) {
        try {
            document.dispatchEvent(new CustomEvent('mesto:' + name, { detail: detail }));
        }
        catch (err) { }
    }
    /* При изменении данных статус становится черновиком.
       Причину отказа сохраняем, пока документы не отправлены повторно. */
    function touch(o) {
        if (!o.on) {
            o.status = 'none';
            return;
        }
        if (o.status === 'none' ||
            o.status === 'pending' ||
            o.status === 'verified' ||
            o.status === 'rejected') {
            o.status = 'draft';
        }
    }
    IC.doc = '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>';
    IC.up = '<path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M5 19h14"/>';
    IC.shield = '<path d="M12 3l7 3v5.5c0 4.3-2.9 7.6-7 9.5-4.1-1.9-7-5.2-7-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>';
    function slot(o, d) {
        var f = o.docs.filter(function (x) {
            return x.kind === d.k;
        })[0];
        if (f) {
            return '<div class="slot has"><span class="sico">' + ic('doc') + '</span><div class="sbody"><b>' +
                esc(d.name) + '</b><span class="muted sm">' + esc(f.name) + ' · ' + size(f.size) + '</span></div>' +
                '<label class="filebtn sm2"><input type="file" data-own-file="' + d.k +
                '" accept="image/*,.pdf,.heic" aria-label="Заменить: ' + esc(d.name) +
                '"><span>Заменить</span></label>' +
                '<button type="button" class="chip sm2" data-oa="rm" data-ov="' + f.id +
                '" aria-label="Убрать файл: ' + esc(d.name) + '">' + ic('x', 16) + '</button></div>';
        }
        return '<div class="slot"><span class="sico">' + ic('doc') + '</span><div class="sbody"><b>' +
            esc(d.name) + '</b><span class="muted sm">' + esc(d.hint) + '</span></div>' +
            '<label class="filebtn"><input type="file" data-own-file="' + d.k +
            '" accept="image/*,.pdf,.heic" aria-label="Выбрать файл: ' + esc(d.name) + '">' +
            ic('up', 16) + '<span>Файл</span></label></div>';
    }
    /* Карточка владельца. ctx: signup | account */
    function card(ctx) {
        var o = get();
        var st = STATUS[o.status] || STATUS.none;
        var h;
        var lock = (o.status === 'pending' || o.status === 'verified');
        var dis = lock ? ' disabled' : '';
        h = '<section class="card owncard" id="own" data-ctx="' + ctx + '"><div class="ownhd"><div style="min-width:0"><div class="lbl">' +
            ic('shield', 18) + ' Я владелец парковочного места</div>' +
            '<div class="muted sm">Нужно, чтобы сдавать место. ' +
            (ctx === 'signup'
                ? 'Можно указать сейчас или позже в аккаунте.'
                : 'Можно указать в любой момент.') +
            '</div></div>' +
            '<input type="checkbox" class="sw" data-own="on" aria-label="Я владелец парковочного места"' +
            (o.on ? ' checked' : '') + '></div>';
        if (!o.on)
            return h + '</section>';
        h += '<div class="ownst"><span class="st ' + st[1] + '">' + st[0] + '</span>' +
            (o.status === 'pending'
                ? '<span class="muted sm">отправлено: ' + esc(o.sentAt) + '. Проверяем, обычно до двух рабочих дней.</span>'
                : '') +
            (o.status === 'verified'
                ? '<span class="muted sm">можно публиковать места</span>'
                : '') +
            ((o.reason || o.status === 'rejected')
                ? '<div class="muted sm" style="margin-top:8px;display:block;width:100%;flex-basis:100%"><b>Причина отказа:</b> ' +
                    esc(o.reason || 'Документы не подошли.') +
                    ' Исправьте документы и отправьте снова.</div>'
                : '') +
            '</div>';
        h += '<div class="two ownloc"><div><label class="sm muted" for="own-pk">Улица</label><select id="own-pk" data-own="parking"' + dis + '>' +
            (typeof STREETS !== 'undefined' ? STREETS : []).map(function (st) {
                return '<option value="' + st.id + '"' + (o.parking === st.id ? ' selected' : '') + '>' +
                    esc(st.name) + '</option>';
            }).join('') +
            '<option value="other"' + (o.parking === 'other' ? ' selected' : '') + '>Другой адрес</option></select></div>' +
            '<div><label class="sm muted" for="own-pl">Номер места</label><input id="own-pl" type="text" inputmode="text" data-own="place" placeholder="например, 128" value="' +
            esc(o.place) + '" autocomplete="off"' + dis + '></div></div>' +
            (lock
                ? '<button type="button" class="linkbtn" style="margin-top:8px" data-oa="edit">Изменить данные</button>'
                : '');
        h += '<p class="hint bad" id="own-err"' +
            (placeErr(o) ? '' : ' hidden') +
            ' style="margin-top:8px">' + esc(placeErr(o)) + '</p>';
        if (!lock) {
            h += '<button type="button" class="cta ghost pickbtn" style="margin-top:8px" data-a="pickmap" data-v="owner">' +
                ic('pin', 18) + ' Выбрать на карте</button>';
        }
        if (o.parking === 'other') {
            h += '<div style="margin-top:8px"><label class="sm muted" for="own-ad">Адрес</label><input id="own-ad" type="text" data-own="addr" placeholder="улица, дом" value="' +
                esc(o.addr) + '" autocomplete="off"' + dis + '></div>';
        }
        h += '<div class="slots">' + DOC_KINDS.map(function (d) {
            return slot(o, d);
        }).join('') + '</div>' +
            '<p class="hint" style="margin-top:8px">Фото или PDF, до ' + MAX_MB +
            ' МБ. Документы видим только мы, другим пользователям они не показываются.</p>';
        if (ctx === 'account') {
            if (o.status === 'draft' || o.status === 'rejected' || o.status === 'none') {
                if (live('owner')) {
                    h += '<button type="button" class="chip" data-oa="save">Сохранить данные места</button>';
                }
                h += '<div style="margin-top:12px">' + consentHtml('owner', ['privacy']) + '</div>' +
                    '<button type="button" class="cta" style="margin-top:4px" data-oa="submit">Отправить на проверку</button>' +
                    (complete(o) ? '' :
                        '<p class="hint">Нужно: номер места, документ на место и технический паспорт.</p>');
            }
            if (o.status === 'pending' && !serverOwner() && /[?&]demo\b/.test(location.search)) {
                h += '<div class="demobox"><span class="muted sm">Демо: админки пока нет, исход проверки можно сыграть самой.</span><div class="two">' +
                    '<button type="button" class="chip" data-oa="ok">Подтвердить</button>' +
                    '<button type="button" class="chip" data-oa="no">Отклонить</button></div></div>';
            }
        }
        else if (complete(o)) {
            h += '<p class="hint">Документы уйдут на проверку сразу после создания аккаунта.</p>';
        }
        return h + '</section>';
    }
    /* Перерисовываем только карточку, не всю страницу */
    function redraw() {
        var el = document.getElementById('own');
        if (!el)
            return;
        var t = document.createElement('div');
        t.innerHTML = card(el.getAttribute('data-ctx') === 'signup' ? 'signup' : 'account');
        if (t.firstChild)
            el.replaceWith(t.firstChild);
    }
    /* Блок на вкладке «Сдать» */
    function gate() {
        if (!state.user) {
            return '<div class="note"><b>Опубликовать можно после регистрации.</b> Если вы владелец места, это можно указать сразу при регистрации или позже в аккаунте.</div>';
        }
        var o = get();
        if (o.on && o.status === 'verified') {
            return '<div class="note" style="display:flex;gap:10px;align-items:center">' +
                ic('shield', 20) + '<span><b>Вы подтверждённый владелец.</b> Место появится в аренде без пометок.</span></div>';
        }
        if (o.on && o.status === 'pending') {
            return '<div class="note"><b>Документы на проверке.</b> Место можно опубликовать, пока идёт проверка оно будет с пометкой «Проверка документов».</div>';
        }
        return '<div class="note"><b>Чтобы сдавать место, подтвердите, что вы владелец.</b> Отметьте это в аккаунте и приложите документы на место и технический паспорт.' +
            '<button type="button" class="cta dark" style="margin-top:10px;min-height:48px;font-size:15px" data-oa="go">Указать и приложить документы</button></div>';
    }
    function serverOwner() {
        return live('owner') || live('listings');
    }
    function canPublish() {
        var o = get();
        return !!(state.user && o.on && (o.status === 'verified' || (!serverOwner() && o.status === 'pending')));
    }
    function listingBadge(l) {
        if (l.mine) {
            var o = get();
            if (o.status === 'verified') {
                return '<span class="fact lime">' + ic('shield') + 'Владелец подтверждён</span>';
            }
            if (o.status === 'pending') {
                return '<span class="fact">' + ic('doc') + 'Проверка документов</span>';
            }
            return '';
        }
        return '<span class="fact">' + ic('shield') + 'Документы проверены</span>';
    }
    /* При регистрации забираем то, что гость успел заполнить */
    function take(reset = true) {
        var o = reset ? draft : { ...draft, docs: [...draft.docs] };
        if (reset)
            draft = fresh();
        if (o.on) {
            if (complete(o)) {
                o.status = 'pending';
                o.sentAt = stamp();
            }
            else {
                o.status = 'draft';
            }
        }
        return o;
    }
    function go() {
        state.tab = 'account';
        state.gate = '';
        render(true);
        if (state.user)
            emit('tab', 'account');
        var el = document.getElementById('own');
        if (el && el.scrollIntoView)
            el.scrollIntoView({ block: 'center' });
    }
    function addFile(kind, file) {
        var o = get();
        if (!OK_EXT.test(file.name) && !/^image\//.test(file.type) && file.type !== 'application/pdf') {
            toast('Подходят фото и PDF');
            return false;
        }
        if (file.size > MAX_MB * 1048576) {
            toast('Файл больше ' + MAX_MB + ' МБ');
            return false;
        }
        const replaced = kind === 'other' ? [] : o.docs.filter(d => d.kind === kind);
        o.docs = o.docs.filter(d => !replaced.includes(d));
        var d = {
            id: 'f' + (seq++),
            kind: kind,
            name: file.name,
            size: file.size,
            file: file
        };
        o.docs.push(d);
        touch(o);
        emit('owner-doc', { doc: d, owner: o, replaced: replaced.filter(doc => doc.sid) });
        return true;
    }
    document.addEventListener('click', function (e) {
        if (!(e.target instanceof Element))
            return;
        var t = e.target.closest('[data-oa]');
        if (!t || (t instanceof HTMLButtonElement && t.disabled))
            return;
        var a = t.getAttribute('data-oa');
        var v = t.getAttribute('data-ov');
        var o = get();
        if (a === 'go') {
            go();
        }
        else if (a === 'edit') {
            o.status = 'draft';
            redraw();
        }
        else if (a === 'rm') {
            var gone = o.docs.filter(function (d) {
                return d.id === v;
            })[0];
            o.docs = o.docs.filter(function (d) {
                return d.id !== v;
            });
            touch(o);
            emit('owner-doc-remove', { id: v, doc: gone, owner: o });
            redraw();
        }
        else if (a === 'save' && live('owner') && state.user) {
            const error = placeErr(o);
            if (error) {
                toast(error);
                return;
            }
            if (!o.place.trim() || (o.parking === 'other' && !o.addr.trim())) {
                toast('Укажите адрес и номер места');
                return;
            }
            emit('owner-save', { owner: o });
        }
        else if (a === 'submit') {
            if (!complete(o)) {
                toast(!String(o.place).trim()
                    ? 'Укажите номер места'
                    : placeErr(o)
                        ? placeErr(o)
                        : (o.parking === 'other' && !String(o.addr).trim()
                            ? 'Укажите адрес'
                            : 'Приложите документ на место и технический паспорт'));
                return;
            }
            var ce = consentCheck('owner', ['privacy']);
            if (ce) {
                toast(ce);
                return;
            }
            if (live('owner') && state.user) {
                emit('owner-submit', { owner: o });
                return;
            }
            /* Статус деморежима хранится только в памяти. */
            o.status = 'pending';
            o.sentAt = stamp();
            o.reason = '';
            redraw();
            /* Передаём документы и данные серверному API-модулю */
            emit('owner-submit', { owner: o });
            consentReset('owner');
            toast('Отправили на проверку');
        }
        else if (a === 'ok' && !serverOwner()) {
            o.status = 'verified';
            o.reason = '';
            emit('owner-demo', { status: 'verified' });
            redraw();
            toast('Подтверждено. Можно сдавать место');
        }
        else if (a === 'no' && !serverOwner()) {
            o.status = 'rejected';
            o.reason = 'Не виден номер места на документе.';
            emit('owner-demo', { status: 'rejected' });
            redraw();
        }
    });
    document.addEventListener('change', function (e) {
        var t = e.target, o;
        if (!(t instanceof HTMLInputElement) && !(t instanceof HTMLSelectElement))
            return;
        if (t instanceof HTMLInputElement && t.getAttribute('data-own-file')) {
            var f = t.files && t.files[0];
            if (!f)
                return;
            var kind = t.getAttribute('data-own-file');
            if (kind !== 'title' && kind !== 'tp' && kind !== 'other')
                return;
            if (addFile(kind, f)) {
                redraw();
            }
            t.value = '';
        }
        else if (t instanceof HTMLInputElement && t.getAttribute('data-own') === 'on') {
            o = get();
            o.on = t.checked;
            touch(o);
            emit('owner-toggle', { owner: o });
            redraw();
        }
        else if (t.getAttribute && t.getAttribute('data-own') === 'parking') {
            o = get();
            o.parking = t.value;
            o.spotId = null;
            touch(o);
            redraw();
        }
    });
    document.addEventListener('input', function (e) {
        var t = e.target;
        if (!(t instanceof HTMLInputElement))
            return;
        var k = t.getAttribute && t.getAttribute('data-own');
        if (k === 'place' || k === 'addr') {
            get()[k] = t.value;
            if (k === 'place')
                get().spotId = null; /* номер вписали руками: выбор на карте больше не действует */
        }
        if (k === 'place') {
            var er = document.getElementById('own-err');
            var msg = placeErr(get());
            if (er) {
                er.textContent = msg;
                er.hidden = !msg;
            }
        }
    });
    /* Из режима «выбрать на карте»: улица и номер места */
    function setPlace(parking, place, spotId) {
        var o = get();
        o.on = true;
        o.parking = parking;
        o.place = String(place);
        o.spotId = spotId || null;
        touch(o);
    }
    return {
        redraw: redraw,
        setPlace: setPlace,
        placeErr: placeErr,
        card: card,
        gate: gate,
        canPublish: canPublish,
        badge: listingBadge,
        take: take,
        go: go,
        get: get,
        esc: esc,
        complete: complete,
        kinds: DOC_KINDS
    };
})();
