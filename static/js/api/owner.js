"use strict";
/* Место есть: сервер, раздел «владелец места» (флаг owner).
   Формы находятся в features/owner/owner.ts, адреса API остаются прежними. */
(function () {
    var on = API.on, ev = API.ev, soft = API.soft, say = API.say;
    function mapOwner(data) {
        var o = data || {};
        return {
            on: !!o.is_owner,
            parking: o.parking || 'other',
            addr: o.addr || '',
            place: o.place || '',
            spotId: o.spot_id || null,
            status: o.status || (o.is_owner ? 'draft' : 'none'),
            sentAt: o.submitted_at || '',
            reason: o.reject_reason || '',
            docs: (o.documents || []).map(function (d) {
                return { id: 's' + d.id, sid: d.id, kind: d.kind, name: d.name, size: d.size };
            })
        };
    }
    API.map.owner = mapOwner;
    function ownerBody(o) {
        return { is_owner: !!o.on, parking: o.parking, addr: o.addr, place: o.place, spot_id: o.spotId || null };
    }
    var ownerStatusTimer = null;
    function stopOwnerStatusCheck() {
        if (ownerStatusTimer !== null)
            clearInterval(ownerStatusTimer);
        ownerStatusTimer = null;
    }
    function startOwnerStatusCheck() {
        stopOwnerStatusCheck();
        ownerStatusTimer = setInterval(function () {
            const user = state.user, current = user?.owner;
            if (!on('owner') || !user || !current || current.status !== 'pending') {
                stopOwnerStatusCheck();
                return;
            }
            API.get('/api/me/owner/').then(function (data) {
                // Ответ относится к тому профилю, для которого запрос был отправлен.
                if (!data || state.user !== user || user.owner !== current)
                    return;
                var updated = mapOwner(data);
                if (current.status !== updated.status || current.reason !== updated.reason) {
                    if (data.spot_id === undefined)
                        updated.spotId = current.spotId;
                    user.owner = updated;
                    render();
                    if (updated.status !== 'pending')
                        stopOwnerStatusCheck();
                }
            }).catch(soft);
        }, 10000);
    }
    function uploadDoc(d) {
        if (!d.file)
            return Promise.reject(new Error('Выберите файл документа'));
        var fd = new FormData();
        fd.append('kind', d.kind);
        fd.append('file', d.file, d.name);
        return API.upload('/api/me/owner/documents/', fd).then(function (r) {
            if (!r)
                throw new Error('Сервер не подтвердил загрузку документа');
            d.sid = r.id;
            return r;
        });
    }
    async function syncOwnerAll(o, submit) {
        await API.put('/api/me/owner/', ownerBody(o));
        // Сначала поля, затем каждый файл по очереди, после них — отправка на проверку.
        for (var d of o.docs) {
            if (d.file)
                await uploadDoc(d);
        }
        return submit
            ? API.post('/api/me/owner/submit/')
            : API.get('/api/me/owner/');
    }
    ev('owner-toggle', function (d) {
        if (!on('owner') || !state.user)
            return;
        API.put('/api/me/owner/', ownerBody(d.owner)).catch(say);
    });
    ev('owner-doc', function (d) {
        if (!on('owner') || !state.user)
            return;
        API.put('/api/me/owner/', ownerBody(d.owner)).then(function () {
            return uploadDoc(d.doc);
        }).catch(function (e) {
            d.owner.docs = d.owner.docs.filter(function (x) { return x !== d.doc; });
            say(e);
            if (document.getElementById('own'))
                render();
        });
    });
    ev('owner-doc-remove', function (d) {
        if (on('owner') && state.user && d.doc?.sid) {
            API.del('/api/me/owner/documents/' + d.doc.sid + '/').catch(soft);
        }
    });
    ev('owner-submit', function (d) {
        const user = state.user;
        if (!on('owner') || !user)
            return;
        API.put('/api/me/owner/', ownerBody(d.owner))
            .then(function () { return API.post('/api/me/owner/submit/'); })
            .then(function (j) {
            if (state.user !== user || user.owner !== d.owner)
                return;
            if (!j)
                throw new Error('Сервер не подтвердил отправку документов');
            d.owner.status = j.status || 'pending';
            d.owner.sentAt = j.submitted_at || d.owner.sentAt;
            render();
            startOwnerStatusCheck();
        })
            .catch(function (e) {
            if (state.user === user && user.owner === d.owner) {
                d.owner.status = 'draft';
                render();
                say(e);
            }
        });
    });
    ev('registered', function (d) {
        var o = d.owner, user = state.user;
        if (!on('owner') || !o || !user)
            return;
        var currentUser = user;
        function show(data) {
            if (state.user !== currentUser)
                return;
            if (!data)
                throw new Error('Сервер не вернул данные владельца');
            currentUser.owner = mapOwner(data);
            render();
            if (currentUser.owner.status === 'pending')
                startOwnerStatusCheck();
        }
        syncOwnerAll(o, o.status === 'pending').then(show).catch(function (e) {
            if (state.user !== currentUser)
                return;
            var message = e instanceof Error ? e.message : 'Ошибка загрузки';
            toast('Аккаунт создан, но документы не отправились: ' + message + '. Добавьте их в аккаунте');
            API.get('/api/me/owner/').then(show).catch(soft);
        });
    });
    ev('logout', stopOwnerStatusCheck);
})();
