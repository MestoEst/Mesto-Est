/* Место есть: сервер, раздел «владелец места» (флаг owner).
   Формы находятся в features/owner/owner.ts, адреса API остаются прежними. */
var OWNER_API = (function () {
  var on = API.on, ev = API.ev, soft = API.soft, say = API.say;

  function mapOwner(data?: MestoOwnerResponse | null): MestoOwner {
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
      docs: (o.documents || []).map(function (d): MestoOwnerDocument {
        return {id: 's' + d.id, sid: d.id, kind: d.kind, name: d.name, size: d.size};
      })
    };
  }

  API.map.owner = mapOwner;

  function ownerBody(o: MestoOwner) {
    return {is_owner: !!o.on, parking: o.parking, addr: o.addr, place: o.place, spot_id: o.spotId || null};
  }

  var ownerStatusTimer: ReturnType<typeof setInterval> | null = null;

  function stopOwnerStatusCheck(): void {
    if (ownerStatusTimer !== null) clearInterval(ownerStatusTimer);
    ownerStatusTimer = null;
  }

  let ownerRead: {user: MestoUser; request: Promise<MestoOwner | null>} | null = null;
  const ownerWrites = new WeakMap<MestoOwner, Promise<void>>();
  const submitting = new WeakSet<MestoOwner>();

  function refreshOwner(): Promise<MestoOwner | null> {
    const user = state.user, current = user?.owner;
    if (!on('owner') || !user || !current) return Promise.resolve(null);
    if (ownerRead?.user === user) return ownerRead.request;
    const before = ownerBody(current), status = current.status, docs = current.docs;
    const request = API.get<MestoOwnerResponse>('/api/me/owner/').then(function (data) {
      if (!data || state.user !== user || user.owner !== current) return null;
      const updated = mapOwner(data);
      if (current.status !== status || current.docs !== docs || submitting.has(current) ||
          ownerWrites.has(current) || JSON.stringify(ownerBody(current)) !== JSON.stringify(before)) return null;
      // Refresh review metadata without replacing a draft or local documents.
      if ((status === 'pending' || status === 'verified') &&
          (current.status !== updated.status || current.sentAt !== updated.sentAt || current.reason !== updated.reason)) {
        current.status = updated.status;
        current.sentAt = updated.sentAt;
        current.reason = updated.reason;
        if (state.tab === 'account') ownCall('redraw');
        if (state.tab === 'offer') render();
      }
      if (current.status !== 'pending') stopOwnerStatusCheck();
      return updated;
    }).finally(function () {
      if (ownerRead?.request === request) ownerRead = null;
    });
    ownerRead = {user, request};
    return request;
  }

  function startOwnerStatusCheck(): void {
    if (ownerStatusTimer !== null) return;
    ownerStatusTimer = setInterval(function () {
      if (state.user?.owner?.status !== 'pending') stopOwnerStatusCheck();
      else refreshOwner().catch(soft);
    }, 10000);
  }

  function queueOwnerWrite(owner: MestoOwner, write: (isCurrent: () => boolean) => Promise<void>): void {
    const user = state.user;
    if (!user || !on('owner')) return;
    const isCurrent = () => state.user === user && user.owner === owner;
    const previous = ownerWrites.get(owner) || Promise.resolve();
    const request = previous.then(async function () {
      if (isCurrent()) await write(isCurrent);
    }).catch(function (error: unknown) {
      if (isCurrent()) say(error);
    }).finally(function () {
      if (ownerWrites.get(owner) === request) ownerWrites.delete(owner);
    });
    ownerWrites.set(owner, request);
  }

  function uploadDoc(d: MestoOwnerDocument): Promise<MestoOwnerDocumentResponse> {
    if (!d.file) return Promise.reject(new Error('Выберите файл документа'));
    var fd = new FormData();
    fd.append('kind', d.kind);
    fd.append('file', d.file, d.name);
    return API.upload<MestoOwnerDocumentResponse>('/api/me/owner/documents/', fd).then(function (r) {
      if (!r) throw new Error('Сервер не подтвердил загрузку документа');
      d.sid = r.id;
      delete d.file;
      return r;
    });
  }

  ev<MestoOwnerEvent>('owner-toggle', function (d) {
    const body = ownerBody(d.owner);
    queueOwnerWrite(d.owner, async function () {
      await API.put('/api/me/owner/', body);
    });
  });

  ev<MestoOwnerEvent>('owner-save', function (d) {
    const body = ownerBody(d.owner);
    queueOwnerWrite(d.owner, async function (isCurrent) {
      const data = await API.put<MestoOwnerResponse>('/api/me/owner/', body);
      if (!data) throw new Error('Сервер не подтвердил сохранение места');
      if (isCurrent()) {
        if (JSON.stringify(ownerBody(d.owner)) === JSON.stringify(body) && d.owner.status === 'draft') {
          const saved = mapOwner(data);
          d.owner.status = saved.status;
          d.owner.sentAt = saved.sentAt;
          d.owner.reason = saved.reason;
          ownCall('redraw');
          if (saved.status === 'pending') startOwnerStatusCheck();
        }
        toast('Данные места сохранены');
      }
    });
  });

  ev<MestoOwnerDocumentEvent>('owner-doc', function (d) {
    const body = ownerBody(d.owner);
    queueOwnerWrite(d.owner, async function (isCurrent) {
      try {
        await API.put('/api/me/owner/', body);
        if (isCurrent() && d.owner.docs.includes(d.doc)) await uploadDoc(d.doc);
      } catch (error) {
        if (d.owner.docs.includes(d.doc)) {
          d.owner.docs = d.owner.docs.filter(doc => doc !== d.doc).concat(d.replaced || []);
          if (isCurrent()) ownCall('redraw');
        }
        throw error;
      }
    });
  });

  ev<MestoOwnerDocumentRemoveEvent>('owner-doc-remove', function (d) {
    if (!d.doc || !d.owner) return;
    const doc = d.doc;
    queueOwnerWrite(d.owner, async function (isCurrent) {
      if (!doc.sid) return;
      try {
        await API.del('/api/me/owner/documents/' + doc.sid + '/');
      } catch (error) {
        if (isCurrent() && !d.owner.docs.some(item => item.kind === doc.kind && doc.kind !== 'other')) {
          d.owner.docs.push(doc);
          ownCall('redraw');
        }
        throw error;
      }
    });
  });

  ev<MestoOwnerEvent>('owner-submit', function (d) {
    const owner = d.owner, body = ownerBody(owner);
    if (!on('owner') || !state.user || submitting.has(owner)) return;
    submitting.add(owner);
    queueOwnerWrite(owner, async function (isCurrent) {
      try {
        await API.put('/api/me/owner/', body);
        if (!isCurrent()) return;
        const j = await API.post<MestoOwnerResponse>('/api/me/owner/submit/');
        if (!isCurrent()) return;
        if (!j || j.status !== 'pending') throw new Error('Сервер не подтвердил отправку документов');
        owner.status = j.status;
        owner.sentAt = j.submitted_at || '';
        owner.reason = '';
        consentReset('owner');
        ownCall('redraw');
        toast('Отправили на проверку');
        startOwnerStatusCheck();
      } catch (error) {
        if (isCurrent() && owner.status === 'pending') owner.status = 'draft';
        if (isCurrent()) ownCall('redraw');
        throw error;
      } finally {
        submitting.delete(owner);
      }
    });
  });

  ev<MestoOwnerEvent & {submit?: boolean}>('registered', function (d) {
    const owner = d.owner, body = ownerBody(owner), docs = owner.docs, status = owner.status;
    const wantsReview = d.submit ?? status === 'pending';
    queueOwnerWrite(owner, async function (isCurrent) {
      function show(data: MestoOwnerResponse | null): void {
        if (!isCurrent()) return;
        if (!data) throw new Error('Сервер не вернул данные владельца');
        if (owner.status !== status || owner.docs !== docs ||
            JSON.stringify(ownerBody(owner)) !== JSON.stringify(body)) return;
        Object.assign(owner, mapOwner(data));
        ownCall('redraw');
        if (owner.status === 'pending') startOwnerStatusCheck();
      }

      try {
        await API.put('/api/me/owner/', body);
        for (const doc of docs) {
          if (!isCurrent()) return;
          if (doc.file) await uploadDoc(doc);
        }
        if (!isCurrent()) return;
        const data = wantsReview ? await API.post<MestoOwnerResponse>('/api/me/owner/submit/')
          : await API.get<MestoOwnerResponse>('/api/me/owner/');
        show(data);
      } catch (error) {
        if (!isCurrent()) return;
        const message = error instanceof Error ? error.message : 'Ошибка загрузки';
        toast('Аккаунт создан, но документы не отправились: ' + message + '. Добавьте их в аккаунте');
        try { show(await API.get<MestoOwnerResponse>('/api/me/owner/')); } catch (reloadError) { soft(reloadError); }
      }
    });
  });

  ev('session', function () {
    stopOwnerStatusCheck();
    if (on('owner') && state.user?.owner?.status === 'pending') startOwnerStatusCheck();
  });
  ev<string>('tab', function (tab) {
    if (tab === 'account' || tab === 'offer') refreshOwner().catch(soft);
  });
  ev('logout', function () {
    stopOwnerStatusCheck();
    ownerRead = null;
  });
  return {refresh: refreshOwner};
})();
