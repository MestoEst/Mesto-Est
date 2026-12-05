"use strict";
/* Место есть: объявления, бронирования и копии договоров.
   Запросы выполняются только при включённых флагах listings, bookings, contracts. */
var LISTINGS_API = (function () {
    var on = API.on, ev = API.ev, soft = API.soft, say = API.say, repaint = API.repaint, n2 = API.n2;
    function price(value) {
        if (value == null || value === '')
            return undefined;
        var amount = n2(value);
        return typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : undefined;
    }
    function mapListing(j) {
        if (!j)
            throw new Error('Сервер не вернул объявление');
        return { id: String(j.id), title: j.title, spotId: j.spot_id, num: j.place_no, street: j.street, dateFrom: j.date_from, timeFrom: j.time_from, zone: j.zone, owner: j.owner, rating: j.rating || '', rev: j.reviews || 0,
            hour: price(j.hour_price), day: price(j.day_price), month: price(j.month_price), free: !!j.free,
            whenText: j.when_text || '', avail: j.avail || [], walk: j.walk || 3, cov: j.covered !== false, ev: !!j.ev, mine: !!j.mine, verified: !!j.verified };
    }
    function mapBooking(j) {
        if (!j)
            throw new Error('Сервер не вернул бронирование');
        return { id: String(j.id), listing: String(j.listing), fmt: j.fmt, qty: j.qty, qtyText: j.qty_text,
            when: j.when_text, total: price(j.total) || 0, status: j.status, createdAt: j.created_at || '', acceptedAt: j.accepted_at || '',
            agreementAvailable: j.agreement_available, sig: j.signature || undefined };
    }
    let listingRevision = 0, bookingRevision = 0;
    let listingLoad = null;
    let listingStatus = 'loading';
    const uncertain = new WeakMap();
    function repaintListings() {
        if (state.tab === 'account') {
            const section = $('#account-listings');
            if (section)
                section.innerHTML = accountListings();
        }
        else if (state.tab === 'offer' || state.tab === 'rent' || state.tab === 'map') {
            repaint();
        }
    }
    function loadListings() {
        const user = state.user;
        if (listingLoad?.user === user && listingLoad.revision === listingRevision)
            return listingLoad.request;
        const revision = ++listingRevision;
        listingStatus = 'loading';
        if (state.tab === 'account')
            repaintListings();
        const request = API.get('/api/listings/').then(function (list) {
            if (state.user !== user || revision !== listingRevision)
                return false;
            if (!Array.isArray(list))
                throw new Error('Сервер не вернул объявления');
            const all = list.map(mapListing);
            DISTRICT.listings = all.filter(l => !l.mine);
            state.mine = all.filter(l => l.mine);
            listingStatus = 'ready';
            repaintListings();
            return true;
        }).catch(function (error) {
            if (state.user === user && revision === listingRevision) {
                listingStatus = 'error';
                repaintListings();
                soft(error);
            }
            return false;
        }).finally(function () {
            if (listingLoad?.request === request)
                listingLoad = null;
        });
        listingLoad = { user, revision, request };
        return request;
    }
    function loadBookings() {
        const user = state.user;
        if (!user)
            return;
        const revision = ++bookingRevision;
        API.get('/api/bookings/').then(function (j) {
            if (state.user !== user || revision !== bookingRevision)
                return;
            const mine = (j?.mine || []).map(mapBooking), incoming = (j?.incoming || []).map(mapBooking);
            state.bookings = mine;
            state.incoming = incoming;
            if (state.tab === 'rent')
                repaint();
            if (state.tab === 'account') {
                const incoming = $('#account-bookings');
                if (incoming)
                    incoming.innerHTML = accountBookings();
            }
        }).catch(soft);
    }
    ev('session', function () { if (on('listings'))
        loadListings(); if (on('bookings'))
        loadBookings(); });
    ev('tab', function (tab) {
        if ((tab === 'rent' || tab === 'account' || tab === 'offer') && on('listings'))
            loadListings();
        if ((tab === 'rent' || tab === 'account') && on('bookings'))
            loadBookings();
    });
    ev('logout', function () {
        state.incoming = [];
        if (on('listings')) {
            listingRevision++;
            listingLoad = null;
            listingStatus = 'loading';
            DISTRICT.listings = [];
        }
    });
    ev('publish', async function (d) {
        const user = state.user;
        if (!on('listings') || !user)
            return;
        const l = d.listing, o = d.offer;
        const pending = uncertain.get(user) || new Set();
        uncertain.set(user, pending);
        let ok = false;
        async function reconcile() {
            if (!await loadListings() || state.user !== user)
                return false;
            pending.delete(o.spotId);
            return state.mine.some(listing => listing.spotId === o.spotId);
        }
        try {
            if (pending.has(o.spotId)) {
                ok = await reconcile();
                if (state.user !== user || ok)
                    return;
                if (pending.has(o.spotId))
                    throw new Error('Не удалось проверить прошлую публикацию. Повторите после восстановления связи.');
            }
            const j = await API.post('/api/listings/', {
                spot_id: o.spotId, zone: o.zone, date_from: o.from, date_to: o.to || o.from,
                all_day: !!o.allDay, time_from: o.allDay ? null : o.t1, time_to: o.allDay ? null : o.t2,
                free: !!o.free, hour_price: o.hour ? n2(o.hp) : null, day_price: o.day ? n2(o.dp) : null,
                month_price: o.month ? n2(o.mp) : null, ev: !!o.ev, place_no: o.num, when_text: l.whenText
            });
            if (state.user !== user)
                return;
            if (!j?.id || !j.mine || j.spot_id !== o.spotId)
                throw new Error('Сервер не подтвердил публикацию');
            const saved = mapListing(j);
            listingRevision++;
            listingStatus = 'ready';
            state.mine = [saved, ...state.mine.filter(item => item !== l && item.id !== saved.id)];
            repaintListings();
            ok = true;
        }
        catch (error) {
            if (state.user !== user)
                return;
            state.mine = state.mine.filter(item => item !== l);
            const status = error.status;
            if (!status || status >= 500) {
                pending.add(o.spotId);
                ok = await reconcile();
            }
            else if (status === 409) {
                // Preserve the actual server reason, including a missing identity number.
                await loadListings();
            }
            if (!ok && state.user === user)
                say(error);
        }
        finally {
            d.done?.(ok);
        }
    });
    ev('book', function (d) {
        if (on('bookings') || !on('contracts') || !d.signature)
            return;
        const user = state.user;
        var b = d.booking, l = listing(String(b.listing));
        API.post('/api/contracts/', {
            booking_ref: b.id, listing: b.listing, title: l?.title || 'Парковочное место',
            place: l?.spotNum || (l?.num != null ? String(l.num) : ''), owner: l?.owner || '',
            when_text: b.when, total: b.total, signature: d.signature
        }).then(function (j) {
            if (state.user === user && j?.emailed)
                toast('Копия договора отправлена на вашу почту');
        }).catch(function (e) { if (state.user === user)
            say(e); });
    });
    ev('book', function (d) {
        if (!on('bookings'))
            return;
        const user = state.user;
        var b = d.booking;
        API.post('/api/bookings/', {
            listing: b.listing, fmt: d.fmt, qty: d.qty, date: d.date, time: d.time, accepted_terms: true, signature: d.signature
        }).then(function (j) {
            if (state.user !== user)
                return;
            var s = mapBooking(j), i = state.bookings.indexOf(b);
            bookingRevision++;
            // Подпись находится в локальной брони, ответ API может её не возвращать.
            s.sig = s.sig || b.sig;
            if (i >= 0)
                state.bookings[i] = s;
            else
                state.bookings.unshift(s);
            repaint();
            d.done?.(true);
        }).catch(function (e) {
            if (state.user !== user)
                return;
            var i = state.bookings.indexOf(b);
            if (i >= 0)
                state.bookings.splice(i, 1);
            repaint();
            say(e);
            d.done?.(false);
        });
    });
    ev('answer', function (d) {
        if (!on('bookings'))
            return;
        const user = state.user;
        API.post('/api/bookings/' + encodeURIComponent(d.id) + '/answer/', { accept: !!d.ok }).then(function (j) {
            if (state.user !== user)
                return;
            var s = mapBooking(j);
            bookingRevision++;
            state.incoming = (state.incoming || []).map(function (x) { return x.id === s.id ? { ...s, sig: x.sig } : x; });
            repaint();
            toast(s.status === 'confirmed' ? 'Бронь подтверждена' : 'Запрос отклонён');
        }).catch(function (e) { if (state.user === user) {
            say(e);
            loadBookings();
        } });
    });
    return { status: () => listingStatus };
})();
