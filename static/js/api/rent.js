"use strict";
/* Место есть: объявления, бронирования и копии договоров.
   Запросы выполняются только при включённых флагах listings, bookings, contracts. */
(function () {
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
    function loadListings() {
        const user = state.user, revision = ++listingRevision;
        API.get('/api/listings/').then(function (list) {
            if (state.user !== user || revision !== listingRevision)
                return;
            var all = (list || []).map(mapListing);
            DISTRICT.listings = all.filter(function (l) { return !l.mine; });
            state.mine = all.filter(function (l) { return l.mine; });
            if (state.tab === 'rent' || state.tab === 'map')
                repaint();
        }).catch(soft);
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
            if (state.tab === 'rent' || state.tab === 'account')
                repaint();
        }).catch(soft);
    }
    ev('session', function () { if (on('listings'))
        loadListings(); if (on('bookings'))
        loadBookings(); });
    ev('tab', function (tab) {
        if (tab === 'rent' && on('listings'))
            loadListings();
        if ((tab === 'rent' || tab === 'account') && on('bookings'))
            loadBookings();
    });
    ev('logout', function () {
        state.incoming = [];
        if (on('listings'))
            DISTRICT.listings = [];
    });
    ev('publish', function (d) {
        if (!on('listings'))
            return;
        const user = state.user;
        var l = d.listing, o = d.offer;
        API.post('/api/listings/', {
            spot_id: o.spotId, zone: o.zone, date_from: o.from, date_to: o.to || o.from,
            all_day: !!o.allDay, time_from: o.allDay ? null : o.t1, time_to: o.allDay ? null : o.t2,
            free: !!o.free, hour_price: o.hour ? n2(o.hp) : null, day_price: o.day ? n2(o.dp) : null,
            month_price: o.month ? n2(o.mp) : null, ev: !!o.ev, place_no: o.num, when_text: l.whenText
        }).then(function (j) {
            if (state.user !== user)
                return;
            var s = mapListing(j), i = state.mine.indexOf(l);
            listingRevision++;
            if (i >= 0)
                state.mine[i] = s;
            else
                state.mine.unshift(s);
            repaint();
            d.done?.(true);
        }).catch(function (e) {
            if (state.user !== user)
                return;
            var i = state.mine.indexOf(l);
            if (i >= 0)
                state.mine.splice(i, 1);
            repaint();
            say(e);
            d.done?.(false);
        });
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
})();
