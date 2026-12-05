"use strict";
/* Место есть: вкладка «Сдать». Форма объявления: где место, даты, цена, предпросмотр, публикация.
   Блок «Я владелец места» подключается из features/owner/owner.js (через ownCall). */
/* формат аренды выбирается один: бесплатно, почасово, посуточно или помесячно */
var LIMITS = { hour: [1, 25] }; /* лимит цены, белорусских рублей (BYN, на экране «Br»): час от 1 до 25. Диапазон задаёт платформа */
var PRICE_KEYS = { hour: 'hp', day: 'dp', month: 'mp' };
let publication = null;
var PUB_DOCS = ['terms', 'offer', 'privacy'];
function newOffer() {
    const z = zone(defSel());
    const today = pdate(offerToday());
    return { street: z?.street || '', zone: z?.id || '', spotId: null, spot: 1, from: null, to: null,
        cm: { y: today.getFullYear(), m: today.getMonth() }, allDay: true, t1: '09:00', t2: '18:00',
        fmt: 'hour', hp: '3', dp: '15', mp: '180', ev: false, own: false };
}
function offerToday() {
    if (!live('listings'))
        return ymd(new Date());
    // Match Django's TIME_ZONE when checking availability, regardless of phone locale.
    const parts = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date());
    return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)?.value).join('-');
}
var offer = newOffer();
API.ev('logout', function () {
    publication = null;
    offer = newOffer();
    consentReset('publish');
});
function selectOfferBay(z, id) {
    if (!z || !z.bays.length)
        return;
    var b = z.bays.find(function (b) { return b.id === id; }) || z.bays[0];
    offer.zone = z.id;
    offer.street = z.street;
    offer.spotId = b.id;
    offer.spot = b.num;
}
/* Своё место владельца: улица и номер из аккаунта (features/owner/owner.js) → место на карте.
   Сдавать можно только его, поэтому выбора улицы, зоны и номера на вкладке «Сдать» нет. */
function ownBay() {
    const o = state.user && state.user.owner;
    if (!o || !o.on || o.parking === 'other')
        return null;
    var st = street(o.parking), num = String(o.place).trim();
    var matches = [];
    if (!st || !/^\d+$/.test(num))
        return null;
    st.zones.forEach(function (zid) {
        const z = zone(zid);
        if (!z)
            return;
        z.bays.forEach(function (b) {
            if (Number(b.num) !== Number(num))
                return;
            matches.push({ z: z, b: b });
        });
    });
    if (o.spotId)
        return matches.find(m => m.b.id === o.spotId) || null;
    return matches.length === 1 ? matches[0] : null;
}
function syncOfferBay() {
    var m = ownBay();
    if (m)
        selectOfferBay(m.z, m.b.id);
    else
        offer.spotId = null;
}
function rangeText() {
    var o = offer;
    if (!o.from)
        return '';
    var f = pdate(o.from), t = pdate(o.to || o.from), txt;
    if (o.to && o.to !== o.from) {
        txt = (f.getMonth() === t.getMonth()) ? f.getDate() + '–' + t.getDate() + ' ' + MS[t.getMonth()] : f.getDate() + ' ' + MS[f.getMonth()] + ' – ' + t.getDate() + ' ' + MS[t.getMonth()];
    }
    else
        txt = f.getDate() + ' ' + MS[f.getMonth()];
    return txt + ', ' + (o.allDay ? 'весь день' : o.t1 + '–' + o.t2);
}
function calHtml() {
    var cm = offer.cm, first = new Date(cm.y, cm.m, 1), start = (first.getDay() + 6) % 7, dim = new Date(cm.y, cm.m + 1, 0).getDate(), tdy = offerToday(), i;
    var h = '<div class="cal"><div class="cal-h"><button type="button"' + A('cal', '-1') + ' aria-label="Предыдущий месяц">‹</button><b>' + MON[cm.m] + ' ' + cm.y + '</b><button type="button"' + A('cal', '1') + ' aria-label="Следующий месяц">›</button></div><div class="cal-g">' +
        ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(function (d) { return '<span class="dw">' + d + '</span>'; }).join('');
    for (i = 0; i < start; i++)
        h += '<span></span>';
    for (i = 1; i <= dim; i++) {
        var s = ymd(new Date(cm.y, cm.m, i)), end = offer.to || offer.from;
        var inr = offer.from && s >= offer.from && end && s <= end, edge = s === offer.from || s === end;
        h += '<button type="button" class="day' + (edge ? ' edge' : (inr ? ' in' : '')) + (s === tdy ? ' today' : '') + '"' + A('cd', s) + (s < tdy ? ' disabled' : '') + ' aria-pressed="' + (!!edge) + '" aria-label="' + i + ' ' + MON[cm.m] + '">' + i + '</button>';
    }
    return h + '</div></div>';
}
function priceErr() {
    const o = offer;
    if (o.fmt === 'free')
        return '';
    const text = o[PRICE_KEYS[o.fmt]].trim();
    if (!/^(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/.test(text))
        return 'Введите цену с точностью до двух знаков после запятой';
    const value = Number(text.replace(',', '.'));
    if (o.fmt === 'hour' && (value < LIMITS.hour[0] || value > LIMITS.hour[1])) {
        return 'Цена за час от ' + LIMITS.hour[0] + ' до ' + LIMITS.hour[1] + ' Br';
    }
    return value <= 0 || value > 99999.99 ? 'Цена должна быть больше 0 и не выше 99 999,99 Br' : '';
}
function priceField(key, label, id, hint) {
    var err = (offer.fmt === 'hour' && key === 'hp') ? priceErr() : '';
    return '<div class="field" style="margin-bottom:12px"><label class="lbl" for="' + id + '" style="font-weight:500;font-size:14px">' + label + '</label><div class="inp' + (err ? ' bad' : '') + '"><input id="' + id + '" type="text" inputmode="decimal" autocomplete="off" value="' + esc(offer[key]) + '" placeholder="0,00"' + (err ? ' aria-invalid="true"' : '') + '><span>Br</span></div>' +
        (hint ? '<div class="limit' + (err ? ' bad' : '') + '" id="' + id + '-h" data-hint="' + esc(hint) + '">' + esc(err || hint) + '</div>' : '') + '</div>';
}
function previewListing() {
    if (SPOT_DATA.status !== 'ready')
        return null;
    syncOfferBay();
    var o = offer, z = zone(o.zone), l = { id: 'prev', title: o.ev ? 'Место с зарядкой' : 'Место во дворе', zone: o.zone, spotId: o.spotId || undefined, bay: z ? z.bays.findIndex(function (b) { return b.id === o.spotId; }) : -1, num: o.spot, street: o.street, owner: state.user ? state.user.name : 'Вы', rating: '', whenText: rangeText() || 'выберите даты', avail: [], walk: 3, cov: false, ev: o.ev, mine: true }, v;
    if (!z || !o.spotId)
        return null;
    if (o.fmt === 'free')
        l.free = true;
    else {
        v = parseP(o[PRICE_KEYS[o.fmt]]);
        if (priceErr())
            return null;
        l[o.fmt] = v;
    }
    return l;
}
function previewHtml() { var l = previewListing(); return l ? card(l, true) : '<p class="muted sm" style="margin:0 4px 12px">Введите цену, здесь появится карточка.</p>'; }
function whereHtml() {
    var o = offer, st = street(o.street), z = zone(o.zone);
    return '<div class="spotrow"><div class="sn">№' + o.spot + '</div><div class="sb"><b>Ваше место</b><span>' + esc(st ? st.name : '') + ' · ' + esc(z?.name || '') + '</span></div></div>' +
        '<p class="hint" style="margin:8px 0 0">Место берётся из вашего аккаунта. <button type="button" class="linkbtn" data-oa="go">Изменить в аккаунте</button></p>';
}
function offerNotice(message, button = 'Перейти в аккаунт') {
    return '<h1 class="h1">Сдать своё место</h1><section class="card"><p class="lbl">' + esc(message) +
        '</p><button type="button" class="cta" data-oa="go">' + esc(button) + '</button></section>';
}
function publicationGate(user) {
    if (!user.pid)
        return 'Добавьте идентификационный номер в личном кабинете';
    if (!ownBay())
        return user.owner?.spotId ? 'Проверьте или заново выберите место в аккаунте' : 'Укажите своё парковочное место';
    switch (user.owner?.status) {
        case 'verified': return '';
        case 'pending': return 'Право собственности проверяется. Публикация станет доступна после подтверждения.';
        case 'rejected': return 'Исправьте замечания и повторно отправьте документы';
        default: return 'Добавьте документы и отправьте заявку на проверку';
    }
}
function offerView() {
    if (!state.user)
        return '<section class="card" role="status">Проверяем вход…</section>';
    if (SPOT_DATA.status !== 'ready')
        return '<section class="card">Дождитесь загрузки мест на вкладке «Карта».</section>';
    syncOfferBay();
    if (live('listings')) {
        const existing = offer.spotId && allListings().find(item => item.spotId === offer.spotId);
        if (existing) {
            return existing.mine
                ? '<h1 class="h1">Место уже опубликовано</h1>' + card(existing, true)
                : offerNotice('Для этого места уже есть объявление');
        }
        const reason = publicationGate(state.user);
        if (reason)
            return offerNotice(reason);
    }
    else if (!offer.spotId)
        return offerNotice('Сначала укажите своё место', 'Указать место в аккаунте');
    var o = offer, fmt = function (k, name) { return '<button type="button" class="chip"' + A('fmt', k) + ' aria-pressed="' + (o.fmt === k) + '">' + name + '</button>'; };
    var pf = o.fmt === 'hour' ? priceField('hp', 'Цена за час', 'of-hp', 'От ' + LIMITS.hour[0] + ' до ' + LIMITS.hour[1] + ' Br в час. Диапазон задаёт платформа, чтобы цены оставались честными.')
        : o.fmt === 'day' ? priceField('dp', 'Цена за сутки', 'of-dp') : o.fmt === 'month' ? priceField('mp', 'Цена за месяц', 'of-mp') : '<p class="muted sm">Место отдаёте бесплатно, например соседям.</p>';
    return '<h1 class="h1">Сдать своё место</h1>' +
        '<section class="card">' +
        '<div class="field"><div class="lbl">1. Где место</div>' + whereHtml() + '</div>' +
        '<div class="field"><div class="lbl">2. Когда свободно</div><p class="sm muted">Нажмите первый день, затем последний. Один день: нажмите его дважды.</p>' + calHtml() +
        '<div class="range">' + (o.from ? rangeText() : 'Даты не выбраны') + '</div>' +
        '<label class="opt"><input type="checkbox" class="sw" id="of-all"' + (o.allDay ? ' checked' : '') + '><span>Весь день</span></label>' +
        (o.allDay ? '' : '<div class="two"><div><label class="sm muted" for="of-t1">С</label><input id="of-t1" type="time" value="' + o.t1 + '"></div><div><label class="sm muted" for="of-t2">До</label><input id="of-t2" type="time" value="' + o.t2 + '"></div></div>') + '</div>' +
        '<div class="field"><div class="lbl">3. Как сдаёте <span class="muted sm" style="font-weight:400">(выберите один вариант)</span></div><div class="chips wrap" role="radiogroup" aria-label="Формат аренды">' + fmt('hour', 'Почасово') + fmt('day', 'Посуточно') + fmt('month', 'Помесячно') + fmt('free', 'Бесплатно') + '</div>' + pf + '</div>' +
        '<div class="field" style="margin-bottom:0"><div class="lbl">4. Детали</div><label class="opt"><input type="checkbox" class="sw" id="of-ev"' + (o.ev ? ' checked' : '') + '><span>Есть зарядка для электромобиля</span></label><p class="hint" style="margin-top:0">Номер, улица и зона видны всем в объявлении: так гость точно знает, куда ехать.</p></div></section>' +
        '<div class="lbl" style="margin:4px 4px 8px">Так увидят ваше место</div><div id="prev">' + previewHtml() + '</div>' +
        '<section class="card"><div class="lbl" style="margin-bottom:10px">Как оформляется сделка</div><ol class="steps"><li>Гость отправляет запрос и принимает условия.</li><li>Вы подтверждаете запрос в приложении.</li><li>' + (live('listings') ? 'Бронь появится в аккаунте водителя.' : 'Договор формируется сам из данных обеих сторон и принимается онлайн. Бумаги не нужны.') + '</li></ol></section>' +
        (live('listings') ? '' : ownCall('gate', '')) +
        consentHtml('publish', PUB_DOCS) +
        '<button type="button" class="cta" style="margin-top:6px"' + A('publish') + (publication?.user === state.user
        ? ' disabled aria-busy="true">Проверяем данные и публикуем…' : '>Опубликовать') + '</button>';
}
function syncText() { }
VIEWS.offer = offerView;
act('fmt', function (v) { if (!isRentalFormat(v))
    return; offer.fmt = v; render(); });
act('opick', function (v) { selectOfferBay(zone(offer.zone), v); render(); });
act('cal', function (v) {
    if (v !== '1' && v !== '-1')
        return;
    syncText();
    offer.cm.m += Number(v);
    if (offer.cm.m > 11) {
        offer.cm.m = 0;
        offer.cm.y++;
    }
    if (offer.cm.m < 0) {
        offer.cm.m = 11;
        offer.cm.y--;
    }
    render();
});
act('cd', function (v) {
    if (!v)
        return;
    syncText();
    if (!offer.from || offer.to) {
        offer.from = v;
        offer.to = null;
    }
    else if (v < offer.from) {
        offer.from = v;
    }
    else {
        offer.to = v;
    }
    render();
});
act('publish', async function () {
    const user = state.user;
    if (!user) {
        AUTH.needAccount('Чтобы сдать место, войдите в аккаунт');
        return;
    }
    if (publication?.user === user)
        return;
    const server = live('listings');
    if (!user.pid) {
        AUTH.needPassport(server ? 'Добавьте идентификационный номер' : 'Добавьте паспортные данные');
        return;
    }
    if (!ownBay()) {
        toast('Проверьте своё место в аккаунте');
        ownCall('go');
        return;
    }
    if (server ? !!publicationGate(user) : !ownCall('canPublish', true)) {
        toast(server ? publicationGate(user) : 'Сначала подтвердите, что вы владелец места');
        return;
    }
    if (!offer.from) {
        toast('Выберите даты, когда место свободно');
        return;
    }
    if (server && (offer.from < offerToday() || (offer.to && offer.to < offer.from))) {
        toast('Проверьте даты аренды');
        return;
    }
    if (server && !offer.allDay) {
        if (offer.fmt !== 'hour') {
            toast('Для этого тарифа выберите весь день');
            return;
        }
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(offer.t1) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(offer.t2) || offer.t1 >= offer.t2) {
            toast('Выберите время начала и окончания аренды');
            return;
        }
    }
    const pe = priceErr();
    if (pe) {
        toast(pe);
        return;
    }
    const preview = previewListing(), spotId = offer.spotId;
    if (!preview || !spotId) {
        toast('Выберите место');
        return;
    }
    if (allListings().some(l => l.spotId === spotId)) {
        toast('Это место уже сдаётся');
        return;
    }
    const ce = consentCheck('publish', PUB_DOCS);
    if (ce) {
        toast(ce);
        return;
    }
    const draft = { spotId, zone: offer.zone, street: offer.street, spot: offer.spot,
        from: offer.from, to: offer.to, allDay: offer.allDay, t1: offer.t1, t2: offer.t2,
        free: offer.fmt === 'free', hour: offer.fmt === 'hour', day: offer.fmt === 'day', month: offer.fmt === 'month',
        hp: offer.hp, dp: offer.dp, mp: offer.mp, ev: offer.ev, num: String(offer.spot) };
    const operation = { user };
    publication = operation;
    function active() { return publication === operation && state.user === user; }
    function finish(ok) {
        if (publication !== operation)
            return;
        publication = null;
        if (state.user !== user)
            return;
        if (ok) {
            consentReset('publish');
            offer.own = false;
            offer.from = null;
            offer.to = null;
            if (state.tab === 'offer' || !server) {
                state.tab = 'rent';
                render(true);
            }
            toast('Место опубликовано');
        }
        else if (state.tab === 'offer')
            render();
    }
    if (!server) {
        state.mine.unshift({ ...preview, id: 'm' + (state.nextId++) });
        finish(true);
        return;
    }
    render();
    try {
        if (live('owner')) {
            const owner = await OWNER_API.refresh();
            if (!active())
                return;
            if (!owner?.on || owner.status !== 'verified' || owner.parking !== draft.street ||
                String(owner.place).trim() !== String(draft.spot) || (owner.spotId && owner.spotId !== spotId)) {
                toast(publicationGate(user) || 'Данные места изменились. Проверьте владельца и место в аккаунте.');
                finish(false);
                return;
            }
        }
        emit('publish', { listing: preview, offer: draft, done: finish });
    }
    catch (error) {
        if (active()) {
            API.say(error);
            finish(false);
        }
    }
});
onChange('of-st', function (el) { var st = street(el.value); if (!st)
    return; offer.street = st.id; selectOfferBay(zone(st.zones[0]), null); render(); });
onChange('of-zn', function (el) { if (!zone(el.value))
    return; selectOfferBay(zone(el.value), null); render(); });
onChange('of-ev', function (el) { if (!(el instanceof HTMLInputElement))
    return; offer.ev = el.checked; render(); });
onChange('of-all', function (el) { if (!(el instanceof HTMLInputElement))
    return; offer.allDay = el.checked; render(); });
onChange('of-own', function (el) { if (!(el instanceof HTMLInputElement))
    return; offer.own = el.checked; });
['hp', 'dp', 'mp'].forEach(function (key) {
    var id = 'of-' + key;
    onInput(id, function (val) {
        offer[key] = val;
        var preview = $('#prev');
        if (preview)
            preview.innerHTML = previewHtml();
        var h = $('#' + id + '-h'), err = priceErr();
        if (h) {
            h.textContent = err || h.getAttribute('data-hint') || h.textContent;
            h.classList.toggle('bad', !!err);
        }
        var box = $('#' + id)?.parentElement;
        if (box)
            box.classList.toggle('bad', !!err);
    });
});
['t1', 't2'].forEach(function (key) { onInput('of-' + key, function (val) { offer[key] = val; }); });
