"use strict";
/* Место есть: вкладка «Аренда». Список мест, фильтры, бронь, договор, ответ владельца на запрос. */
function mainPrice(l) {
    if (l.free && !l.hour && !l.day && !l.month)
        return ['Бесплатно', ''];
    if (l.hour)
        return [fmtP(l.hour), 'Br в час'];
    if (l.day)
        return [fmtP(l.day), 'Br в сутки'];
    return l.month ? [fmtP(l.month), 'Br в месяц'] : ['Цена не указана', ''];
}
function altPrice(l) {
    var a = [];
    if (l.free && (l.hour || l.day || l.month))
        a.push('можно бесплатно');
    if (l.hour && l.day)
        a.push(fmtP(l.day) + ' Br/сутки');
    if (l.month && (l.hour || l.day))
        a.push(fmtP(l.month) + ' Br/мес');
    return a.join(' · ');
}
function lname(l) { if (!l)
    return 'Объявление недоступно'; return (l.num ? '№' + l.num + ' · ' : '') + l.title; }
function card(l, preview) {
    var p = mainPrice(l), alt = altPrice(l);
    return '<article class="l-card"><div class="l-head"><div><div class="l-title">' + (l.num ? '<span class="nn">№' + l.num + '</span>' : '') + esc(l.title) + '</div><div class="muted sm">' + esc(parkName(l)) + ' · ' + esc(l.walk) + ' мин пешком</div></div>' +
        (preview ? '' : '<div class="l-act"><button type="button" class="round soft"' + A('onmap', esc(l.id)) + ' aria-label="Показать на карте: ' + esc(lname(l)) + '">' + ic('pin') + '</button><button type="button" class="round"' + A('book', esc(l.id)) + ' aria-label="Забронировать: ' + esc(lname(l)) + '">' + ic('arrow') + '</button></div>') + '</div>' +
        '<div><div class="price">' + p[0] + (p[1] ? '<small>' + p[1] + '</small>' : '') + '</div>' + (alt ? '<div class="alt">' + alt + '</div>' : '') + '</div>' +
        '<div class="facts"><span class="fact">' + ic('cal') + esc(l.whenText) + '</span><span class="fact">' + ic('user') + esc(l.owner) + (l.rating ? ' · ' + esc(l.rating) : '') + '</span>' +
        (l.ev ? '<span class="fact lime">' + ic('bolt') + 'Зарядка</span>' : '') + (l.mine && !preview ? '<span class="fact lime">Ваше</span>' : '') + ownCall('badge', '', l) + '</div></article>';
}
function rentView() {
    var items = allListings().filter(function (l) {
        if (state.when !== 'all' && (l.avail || []).indexOf(state.when) < 0 && !l.mine)
            return false;
        if (state.fCov && !l.cov)
            return false;
        if (state.fEv && !l.ev)
            return false;
        if (state.fFree && !l.free)
            return false;
        if (state.zoneFilter && l.zone !== state.zoneFilter)
            return false;
        return true;
    });
    var whens = [['all', 'Любое время'], ['today', 'Сегодня'], ['tomorrow', 'Завтра'], ['weekend', 'Выходные']];
    var mine = state.bookings.length ? '<section class="card"><div class="lbl" style="margin-bottom:10px">Мои брони</div>' + state.bookings.map(function (b) {
        var l = listing(b.listing);
        return '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line)"><div><b>' + esc(l?.title || 'Объявление недоступно') + '</b><div class="muted sm">' + esc(b.when) + ', ' + esc(b.qtyText) + ' · ' + (b.total ? money(b.total) : 'бесплатно') + '</div></div><span class="st ' + b.status + '">' + ({ request: 'Запрос', confirmed: 'Подтверждено', declined: 'Отказ' })[b.status] + '</span></div>';
    }).join('') + '</section>' : '';
    return '<h1 class="h1">Места в аренде</h1>' +
        '<div class="chips" role="group" aria-label="Когда нужно">' + whens.map(function (w) { return '<button type="button" class="chip"' + A('when', w[0]) + ' aria-pressed="' + (state.when === w[0]) + '">' + w[1] + '</button>'; }).join('') + '</div>' +
        '<div class="chips" role="group" aria-label="Фильтры"><button type="button" class="chip lime"' + A('flt', 'fFree') + ' aria-pressed="' + state.fFree + '">Бесплатно</button><button type="button" class="chip lime"' + A('flt', 'fEv') + ' aria-pressed="' + state.fEv + '">С зарядкой</button>' +
        (state.zoneFilter ? '<button type="button" class="chip"' + A('zf') + '>' + esc(zone(state.zoneFilter)?.name || 'Зона') + ' ×</button>' : '') + '</div>' +
        mine + (items.length ? '<div class="lgrid">' + items.map(function (l) { return card(l); }).join('') + '</div>' : '<p class="muted">Ничего не нашлось. Попробуйте другое время или уберите фильтры.</p>') +
        '<p class="hint">Номер места, улица и зона указаны в каждом объявлении, их видно сразу.</p>';
}
/* ---------- бронь и договор (окно поверх страницы) ---------- */
var bookingInFlight = null;
var bk = null, BOOK_DOCS = ['offer', 'contract', 'privacy'];
function openBooking() { openModal(bookingHtml()); sigDraw(); }
/* подпись: рисуется на канве, хранится как картинка (data URL) в брони и уходит на сервер вместе с запросом */
function sigDraw() {
    const canvas = document.getElementById('sig');
    if (!(canvas instanceof HTMLCanvasElement) || !bk?.sig)
        return;
    const ctx = canvas.getContext('2d');
    if (!ctx)
        return;
    const signature = bk.sig, draft = bk, img = new Image();
    img.onload = function () { if (bk === draft && bk.sig === signature && canvas.isConnected)
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height); };
    img.src = signature;
}
(function () {
    let active = null;
    function pt(canvas, event) {
        const rect = canvas.getBoundingClientRect();
        return [(event.clientX - rect.left) * canvas.width / (rect.width || 1), (event.clientY - rect.top) * canvas.height / (rect.height || 1)];
    }
    document.addEventListener('pointerdown', function (event) {
        const canvas = event.target;
        if (!(canvas instanceof HTMLCanvasElement) || canvas.id !== 'sig' || !bk)
            return;
        const ctx = canvas.getContext('2d');
        if (!ctx)
            return;
        active = { canvas, ctx, draft: bk, pointerId: event.pointerId };
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#0E100D';
        const p = pt(canvas, event);
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(p[0] + .1, p[1] + .1);
        ctx.stroke();
        try {
            canvas.setPointerCapture(event.pointerId);
        }
        catch (err) { }
        event.preventDefault();
    });
    document.addEventListener('pointermove', function (event) {
        if (!active || event.pointerId !== active.pointerId || bk !== active.draft || !active.canvas.isConnected)
            return;
        const p = pt(active.canvas, event);
        active.ctx.lineTo(p[0], p[1]);
        active.ctx.stroke();
    });
    function stop(event) {
        if (!active || event.pointerId !== active.pointerId)
            return;
        const finished = active;
        active = null;
        if (bk !== finished.draft || !finished.canvas.isConnected)
            return;
        bk.sig = finished.canvas.toDataURL('image/png');
        const status = document.querySelector('.sigrow .muted');
        if (status)
            status.textContent = 'Подпись есть';
    }
    document.addEventListener('pointerup', stop);
    document.addEventListener('pointercancel', stop);
})();
act('sigclear', function () {
    const canvas = document.getElementById('sig');
    if (canvas instanceof HTMLCanvasElement)
        canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    if (bk)
        bk.sig = '';
    const status = document.querySelector('.sigrow .muted');
    if (status)
        status.textContent = 'Подписи пока нет';
});
function isRentalFormat(value) {
    return value === 'free' || value === 'hour' || value === 'day' || value === 'month';
}
function bookingHtml() {
    const draft = bk;
    if (!draft)
        return '<p class="muted">Бронь не выбрана.</p>';
    var l = listing(draft.id), fm = [];
    if (!l)
        return '<p class="muted">Объявление недоступно.</p>';
    if (l.free)
        fm.push(['free', 'Бесплатно']);
    if (l.hour)
        fm.push(['hour', 'Час']);
    if (l.day)
        fm.push(['day', 'Сутки']);
    if (l.month)
        fm.push(['month', 'Месяц']);
    if (!fm.length)
        return '<p class="muted">У объявления не указана цена.</p>';
    if (!draft.fmt || !fm.some(function (f) { return f[0] === draft.fmt; }))
        draft.fmt = fm[0][0];
    var maxq = draft.fmt === 'hour' ? 12 : (draft.fmt === 'month' ? 1 : 14);
    draft.qty = clamp(draft.qty, 1, maxq);
    var total = draft.fmt === 'free' ? 0 : draft.fmt === 'hour' ? (l.hour || 0) * draft.qty : draft.fmt === 'day' ? (l.day || 0) * draft.qty : (l.month || 0) * draft.qty;
    draft.total = total;
    return '<div class="l-title" style="font-size:22px">' + (l.num ? '<span class="nn">№' + l.num + '</span>' : '') + esc(l.title) + '</div><p class="muted sm" style="margin:2px 0 14px">' + esc(parkName(l)) + ' · ' + esc(l.owner) + ' · доступно: ' + esc(l.whenText) + '</p>' +
        '<div class="chips wrap" style="margin-bottom:12px">' + fm.map(function (f) { return '<button type="button" class="chip"' + A('bf', f[0]) + ' aria-pressed="' + (draft.fmt === f[0]) + '">' + f[1] + '</button>'; }).join('') + '</div>' +
        '<div class="two" style="margin-bottom:12px"><div><label class="sm muted" for="bk-d">Дата</label><input id="bk-d" type="date" min="' + ymd(new Date()) + '" value="' + draft.date + '"></div><div><label class="sm muted" for="bk-t">Начало</label><input id="bk-t" type="time" value="' + draft.time + '"></div></div>' +
        (draft.fmt === 'month' ? '' : '<div class="num" style="margin-bottom:6px"><span class="nm">' + (draft.fmt === 'hour' ? 'Сколько часов' : 'Сколько суток') + '</span><div class="step"><button type="button"' + A('bq', '-1') + ' aria-label="Меньше">−</button><b>' + draft.qty + '</b><button type="button"' + A('bq', '1') + ' aria-label="Больше">+</button></div></div>') +
        '<div class="sum"><span class="muted">Итого</span><b>' + (total ? money(total) : 'бесплатно') + '</b></div>' +
        '<div class="doc"><p><b>' + (live('bookings') ? 'Подтверждение брони' : 'Договор сформируется автоматически') + '</b></p><p>' + (live('bookings') ? 'Владелец получит запрос и сможет подтвердить или отклонить бронь.' : 'Из ваших данных и данных владельца. Вы принимаете его в приложении, владелец подтверждает запрос, и договор вступает в силу. Подписывать бумаги не нужно.') + '</p><p><button type="button" class="linkbtn"' + A('doc', 'contract') + '>Посмотреть шаблон договора</button></p></div>' +
        '<div class="sigbox"><div class="lbl" style="margin-bottom:6px">Ваша подпись</div><p class="muted sm" style="margin:0 0 8px">Нарисуйте подпись пальцем или мышью. Она подставится в договор. ' + (live('bookings') ? 'Подпись сохранится вместе с запросом.' : 'Копия договора придёт на почту вам и владельцу.') + '</p>' +
        '<canvas id="sig" width="640" height="220" aria-label="Поле для подписи"></canvas><div class="sigrow"><span class="muted sm">' + (draft.sig ? 'Подпись есть' : 'Подписи пока нет') + '</span><button type="button" class="chip"' + A('sigclear') + '>Очистить</button></div></div>' +
        consentHtml('book', BOOK_DOCS) +
        '<div class="two"><button type="button" class="cta ghost"' + A('close') + '>Отмена</button><button type="button" class="cta"' + A('send') + '>Отправить запрос</button></div>';
}
function agreementHtml(b) {
    if (!b || !state.user)
        return '<p class="muted">Договор недоступен.</p>';
    if (live('bookings')) {
        return '<div class="l-title">Договор № ' + esc(b.id) + '</div>' +
            (b.agreementAvailable === false ? '<p>Договор не был сформирован при подтверждении.</p>' :
                '<p><a href="/bookings/' + encodeURIComponent(b.id) + '/agreement/">Открыть заполненный договор</a></p>') +
            (live('contracts') ? '<button type="button" class="chip"' + A('email-contract', b.id) + '>Отправить сведения о брони на мою почту</button>' : '') +
            '<button type="button" class="cta" style="margin-top:12px"' + A('close') + '>Закрыть</button>';
    }
    var l = listing(b.listing), u = state.user;
    if (!l)
        return '<p class="muted">Объявление недоступно.</p>';
    return '<div class="l-title" style="font-size:22px;margin-bottom:12px">Договор</div><div class="doc">' +
        '<p><b>Стороны.</b> Владелец: ' + esc(l.owner) + '. Пользователь: ' + fullName(u) + (live('bookings') ? '' : ', ИН ' + esc(maskId(u.pid))) + '.</p>' +
        '<p><b>Предмет.</b> Предоставление машино-места: ' + (l.num ? '№' + l.num + ', ' : '') + esc(l.title) + ', ' + esc(parkName(l)) + '.</p>' +
        '<p><b>Срок.</b> ' + esc(b.when) + ', ' + esc(b.qtyText) + '. <b>Цена.</b> ' + (b.total ? money(b.total) : 'бесплатно') + '</p>' +
        '<p><b>Правила.</b> Один автомобиль, правила паркинга и ТС, фото состояния места при въезде и выезде.</p>' +
        '<p><b>Принят в приложении.</b> Пользователь: ' + esc(b.createdAt) + '. Владелец: ' + esc(b.acceptedAt || 'ожидается') + '.</p>' +
        (b.sig ? '<p><b>Подпись пользователя.</b></p><img class="sigimg" alt="Подпись пользователя" src="' + esc(b.sig) + '">' : '') +
        '</div>' +
        '<button type="button" class="cta" style="margin-top:12px"' + A('close') + '>Закрыть</button>';
}
VIEWS.rent = rentView;
act('when', function (v) { if (!v)
    return; state.when = v; render(); });
act('flt', function (v) { if (v !== 'fCov' && v !== 'fEv' && v !== 'fFree')
    return; state[v] = !state[v]; render(); });
act('zf', function () { state.zoneFilter = ''; render(); });
act('book', function (v) {
    if (!requiredElement('#modal').hidden)
        closeModal();
    if (!state.user) {
        AUTH.needAccount('Чтобы бронировать, войдите в аккаунт');
        return;
    }
    var selected = v ? listing(v) : undefined;
    if (!selected) {
        toast('Объявление недоступно');
        return;
    }
    if (selected.mine) {
        toast('Это ваше место');
        return;
    }
    if (!state.user.pid) {
        AUTH.needPassport(live('bookings') ? 'Чтобы бронировать, добавьте идентификационный номер для договора' : 'Чтобы бронировать, добавьте паспортные данные для договора');
        return;
    }
    bk = { id: selected.id, fmt: '', qty: 1, date: selected.dateFrom && selected.dateFrom > ymd(new Date()) ? selected.dateFrom : ymd(new Date()), time: selected.timeFrom || '19:00', total: 0, sig: '' };
    openBooking();
});
act('bf', function (v) { if (!bk || !isRentalFormat(v))
    return; bk.fmt = v; bk.qty = 1; openBooking(); });
act('bq', function (v) { if (!bk || (v !== '1' && v !== '-1'))
    return; bk.qty += Number(v); openBooking(); });
act('send', function () {
    if (!bk || !state.user || bookingInFlight === bk)
        return;
    if (!listing(bk.id)) {
        toast('Объявление недоступно');
        return;
    }
    if (!isRentalFormat(bk.fmt)) {
        toast('Выберите формат аренды');
        return;
    }
    var ce = consentCheck('book', BOOK_DOCS);
    if (ce) {
        toast(ce);
        return;
    }
    if (!bk.date) {
        toast('Выберите дату');
        return;
    }
    if (!bk.sig) {
        toast('Поставьте подпись в окошке');
        return;
    }
    var qt = bk.fmt === 'month' ? '1 мес.' : bk.qty + ' ' + (bk.fmt === 'hour' ? 'ч' : 'сут.');
    var nb = { id: 'b' + (state.nextId++), listing: bk.id, fmt: bk.fmt, qty: bk.qty, qtyText: qt, when: fmtD(bk.date) + ', с ' + bk.time, total: bk.total, status: 'request', createdAt: stamp(), sig: bk.sig };
    const submittedDraft = bk;
    function finish(ok) {
        if (bookingInFlight === submittedDraft)
            bookingInFlight = null;
        if (ok && bk === submittedDraft) {
            consentReset('book');
            closeModal();
            state.tab = 'rent';
            render(true);
            toast('Запрос отправлен владельцу');
        }
    }
    if (live('bookings'))
        bookingInFlight = bk;
    else
        state.bookings.unshift(nb);
    emit('book', { booking: nb, fmt: bk.fmt, qty: bk.qty, date: bk.date, time: bk.time, signature: bk.sig, mailTo: [state.user.email], done: finish });
    if (!live('bookings'))
        finish(true);
});
act('ans', function (v) {
    if (!v)
        return;
    var separator = v.indexOf(':'), p = [v.slice(0, separator), v.slice(separator + 1)];
    if (separator < 0 || (p[0] !== 'ok' && p[0] !== 'no') || !p[1])
        return;
    emit('answer', { id: p[1], ok: p[0] === 'ok' });
    if (live('bookings'))
        return;
    state.bookings.concat(state.incoming || []).forEach(function (b) { if (b.id === p[1]) {
        b.status = p[0] === 'ok' ? 'confirmed' : 'declined';
        if (p[0] === 'ok')
            b.acceptedAt = stamp();
    } });
    render();
    toast(p[0] === 'ok' ? 'Подтверждено. Договор принят обеими сторонами' : 'Запрос отклонён');
});
act('agree', function (v) { openModal(agreementHtml(state.bookings.filter(function (x) { return x.id === v; })[0])); });
onInput('bk-d', function (val) { if (!bk)
    return; bk.date = val; });
onInput('bk-t', function (val) { if (!bk)
    return; bk.time = val; });
act('email-contract', function (v) {
    const user = state.user;
    if (!user || !live('bookings') || !live('contracts')
        || !state.bookings.some(b => b.id === v && b.status === 'confirmed'))
        return;
    API.post('/api/contracts/', { booking_ref: v }).then(reply => {
        if (state.user === user)
            toast(reply?.emailed ? 'Копия договора отправлена на вашу почту' : 'Копия сохранена. Отправка на почту недоступна');
    }).catch((error) => { if (state.user === user)
        API.say(error); });
});
