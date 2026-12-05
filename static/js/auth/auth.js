"use strict";
/* Место есть: РЕГИСТРАЦИЯ, ВХОД, ВЫХОД, ПАСПОРТ. Весь аккаунт-доступ в одном файле, чтобы подключать его к базе данных.
   Для Насти. Подробная памятка: docs/AUTH.md, формат запросов и ответов: docs/API.md (раздел «Аккаунт»).

   Файл состоит из четырёх частей:
     1. ФОРМЫ     какие поля видит человек (HTML)                 → менять, если нужно другое поле
     2. ПРОВЕРКИ  правила: что считается правильной почтой, паролем, паспортом
     3. ДЕЙСТВИЯ  что происходит по клику «Создать аккаунт», «Войти», «Выйти», «Сохранить»
     4. СЕРВЕР    запросы к Django; работают, когда в шаблоне включён флаг  auth: true
   Пока флаг выключен, аккаунт живёт только в памяти страницы (демо). Подключается после api/client.js. */
var AUTH = (function () {
    var ev = API.ev, on = API.on, say = API.say, SIGNUP_DOCS = ['terms', 'privacy'];
    function inputValue(selector) { return $(selector)?.value || ''; }
    /* ================= 1. ФОРМЫ ================= */
    function authSwitch() {
        var m = state.authMode === 'login' ? 'login' : 'new';
        return '<div class="chips" role="group" aria-label="Вход или регистрация"><button type="button" class="chip"' + A('authmode', 'new') + ' aria-pressed="' + (m === 'new') + '">Новый аккаунт</button><button type="button" class="chip"' + A('authmode', 'login') + ' aria-pressed="' + (m === 'login') + '">Уже есть аккаунт</button></div>';
    }
    function loginCard() {
        return '<section class="card"><div class="field"><label class="lbl" for="lg-e">Электронная почта</label><input id="lg-e" type="text" inputmode="email" placeholder="name@mail.by" autocomplete="username"></div>' +
            '<div class="field"><label class="lbl" for="lg-w">Пароль</label><input id="lg-w" type="password" autocomplete="current-password"></div>' +
            '<button type="button" class="cta"' + A('login') + '>Войти</button>' + '</section>';
    }
    let signupDraft = null;
    function signupValue(field) {
        return ' value="' + esc(signupDraft?.[field] || '') + '"';
    }
    function signupCard() {
        return '<section class="card"><div class="field"><label class="lbl" for="ac-s">Фамилия</label><input id="ac-s" type="text" autocomplete="family-name"' + signupValue('surname') + '></div>' +
            '<div class="two"><div class="field"><label class="lbl" for="ac-n">Имя</label><input id="ac-n" type="text" autocomplete="given-name"' + signupValue('name') + '></div><div class="field"><label class="lbl" for="ac-o">Отчество</label><input id="ac-o" type="text" autocomplete="additional-name"' + signupValue('patr') + '></div></div>' +
            '<div class="field"><label class="lbl" for="ac-p">Телефон</label><input id="ac-p" type="tel" placeholder="+375" autocomplete="tel"' + signupValue('phone') + '></div>' +
            '<div class="field"><label class="lbl" for="ac-e">Электронная почта</label><input id="ac-e" type="text" inputmode="email" placeholder="name@mail.by" autocomplete="email"' + signupValue('email') + '></div>' +
            '<div class="field"><label class="lbl" for="ac-w">Пароль</label><input id="ac-w" type="password" placeholder="От 6 знаков" autocomplete="new-password"></div>' +
            ownCall('card', '', 'signup') +
            consentHtml('signup', SIGNUP_DOCS) + '<button type="button" class="cta" style="margin-top:6px"' + A('signup') + (authOperation === 'signup' ? ' disabled aria-busy="true">Создаём аккаунт…' : '>Создать аккаунт') + '</button></section>';
    }
    function passportCard() {
        const serverBooking = on('bookings');
        return '<section class="card"><div class="lbl">' + (serverBooking ? 'Добавьте идентификационный номер' : 'Добавьте паспортные данные') + '</div><p class="muted sm" style="margin:6px 0 12px">' + (serverBooking ? 'Номер хранится в зашифрованном виде и доступен сторонам в договоре после подтверждения брони.' : 'Данные подставляются в демонстрационный договор.') + '</p>' +
            '<div class="field"><label class="lbl" for="pp-i">Идентификационный номер</label><input id="pp-i" type="text" placeholder="3010190A001PB1" maxlength="14" autocapitalize="characters" autocomplete="off"></div>' +
            (serverBooking ? '' : '<div class="field"><label class="lbl" for="pp-n">Серия и номер паспорта</label><input id="pp-n" type="text" placeholder="MP1234567" maxlength="9" autocapitalize="characters" autocomplete="off"></div>') +
            consentHtml('passport', ['privacy']) + '<button type="button" class="cta" style="margin-top:6px"' + A('passport') + '>Сохранить</button></section>';
    }
    /* то, что видит гость на вкладке «Аккаунт»: переключатель «Новый аккаунт / Уже есть» и нужная форма */
    function guestHtml() { return authSwitch() + (state.authMode === 'login' ? loginCard() : signupCard()); }
    /* ================= 2. ПРОВЕРКИ ================= */
    /* Возвращают текст ошибки или пустую строку. Сервер обязан проверять то же самое сам: фронтенду верить нельзя. */
    function checkSignup(f) {
        if (!f.name || !f.surname || !f.phone)
            return 'Заполните фамилию, имя и телефон';
        if (!/^\S+@\S+\.\S+$/.test(f.email))
            return 'Проверьте электронную почту';
        if (f.password.length < 6)
            return 'Пароль от 6 знаков';
        return '';
    }
    function checkPassport(pid, pn, serverBooking) {
        if (!/^\d{7}[A-Z]\d{3}[A-Z]{2}\d$/.test(pid))
            return 'Идентификационный номер: 14 символов, например 3010190A001PB1';
        if (!serverBooking && !/^[A-Z]{2}\d{7}$/.test(pn))
            return 'Паспорт: 2 буквы и 7 цифр, например MP1234567';
        return '';
    }
    /* ================= 3. ДЕЙСТВИЯ ================= */
    /* Отправить человека на вкладку «Аккаунт» с пояснением: используют вкладки «Аренда» и «Сдать» */
    function needAccount(msg) { state.gate = msg; state.tab = 'account'; render(true); toast('Сначала создайте аккаунт'); }
    function needPassport(msg) { state.gate = msg; state.tab = 'account'; render(true); toast(on('bookings') ? 'Добавьте идентификационный номер' : 'Добавьте паспортные данные'); }
    // Serialize mutations of the same Django session. In particular a queued logout
    // must run after an outstanding login/registration, not race its session cookie.
    let authOperation = null;
    let queuedLogout = false, authRevision = 0, sessionReady = false;
    function announceSession() { sessionReady = true; emit('session'); }
    function authAvailable() {
        if (!authOperation)
            return true;
        toast('Дождитесь завершения операции');
        return false;
    }
    function beginAuth(operation) {
        if (!authAvailable())
            return false;
        authOperation = operation;
        authRevision++;
        return true;
    }
    function finishAuth() {
        authOperation = null;
        if (queuedLogout) {
            queuedLogout = false;
            requestLogout();
        }
        else if (!sessionReady)
            announceSession();
    }
    function clearSession() {
        state.user = null;
        state.bookings = [];
        state.mine = [];
        state.gate = '';
        signupDraft = null;
        state.accepted = {};
        state.cons = {};
        emit('logout');
        render(true);
        toast('Вы вышли');
    }
    function requestLogout() {
        if (!on('auth')) {
            clearSession();
            return;
        }
        if (authOperation === 'logout')
            return;
        if (authOperation) {
            queuedLogout = true;
            toast('Выход после завершения операции');
            return;
        }
        if (!beginAuth('logout'))
            return;
        // The Django endpoint returns 204. A redirect, HTML response, CSRF error or
        // failed network request must never be treated as confirmation of logout.
        API.req('POST', '/api/auth/logout/', {}, false, 204).then(clearSession)
            .catch(function () { toast('Не удалось подтвердить выход. Проверьте сеть и повторите.'); })
            .finally(finishAuth);
    }
    act('authmode', function (v) { if (!authAvailable())
        return; state.authMode = v === 'login' ? 'login' : 'new'; render(); });
    act('signup', function () {
        if (!authAvailable())
            return;
        var f = { name: inputValue('#ac-n').trim(), surname: inputValue('#ac-s').trim(), patr: inputValue('#ac-o').trim(), phone: inputValue('#ac-p').trim(), email: inputValue('#ac-e').trim(), password: inputValue('#ac-w') };
        var err = checkSignup(f) || consentCheck('signup', SIGNUP_DOCS);
        if (err) {
            toast(err);
            return;
        }
        const user = { name: f.name, surname: f.surname, patr: f.patr, phone: f.phone, email: f.email, pid: null, passport: null, owner: ownCall('take', null, !on('auth')) };
        state.gate = '';
        if (on('auth')) {
            emit('signup', { user, password: f.password });
            return;
        }
        consentReset('signup');
        state.user = user;
        emit('signup', { user, password: f.password });
        render(true);
        toast('Аккаунт создан');
    });
    act('login', function () {
        if (!authAvailable())
            return;
        var le = inputValue('#lg-e').trim(), lw = inputValue('#lg-w');
        if (!live('auth')) {
            toast('Аккаунт не найден. Создайте новый');
            return;
        }
        if (!le || !lw) {
            toast('Введите почту и пароль');
            return;
        }
        emit('login', { email: le, password: lw }); /* → POST /api/auth/login/ */
    });
    act('passport', function () {
        if (!state.user)
            return;
        var pid = inputValue('#pp-i').trim().toUpperCase(), pn = inputValue('#pp-n').trim().toUpperCase();
        const serverBooking = on('bookings');
        var err = checkPassport(pid, pn, serverBooking) || consentCheck('passport', ['privacy']);
        if (err) {
            toast(err);
            return;
        }
        consentReset('passport');
        if (serverBooking) {
            const input = document.querySelector('#pp-i');
            if (input)
                input.value = '';
            emit('passport', { pid: pid, passport: '' });
            return;
        }
        state.user.pid = pid;
        state.user.passport = pn.slice(0, 2) + '•••' + pn.slice(-2);
        state.gate = '';
        emit('passport', { pid: pid, passport: pn }); /* → PUT /api/me/passport/ */
        render(true);
        toast('Данные сохранены');
    });
    act('logout', requestLogout);
    /* ================= 4. СЕРВЕР (флаг auth) ================= */
    /* ответ сервера → то, что понимает интерфейс (имена полей см. docs/API.md) */
    function mapUser(j) {
        return { id: j.id, name: j.name, surname: j.surname, patr: j.patronymic || '', phone: j.phone, email: j.email,
            pid: j.passport_set ? (j.pid_masked || '•••••••••••••') : null, passport: j.passport_masked || null, identityVerified: j.identity_verified === true,
            owner: API.map.owner ? API.map.owner(j.owner) : undefined };
    }
    /* человек вошёл: кладём его в state и сообщаем остальным модулям («session»), что можно грузить его данные */
    function setUser(j, owner) {
        if (!j?.id)
            throw new Error('Сервер не вернул данные аккаунта');
        state.user = mapUser(j);
        if (owner)
            state.user.owner = owner;
        state.gate = '';
        announceSession();
        render(true);
    }
    /* при открытии страницы: если есть сессия Django, человек остаётся вошедшим */
    ev('ready', function () {
        if (!on('auth')) {
            announceSession();
            return;
        }
        const revision = authRevision;
        API.get('/api/me/').then(function (j) {
            if (revision !== authRevision)
                return;
            if (j && j.id)
                setUser(j);
            else
                announceSession();
        }).catch(function () { if (revision === authRevision)
            announceSession(); });
    });
    ev('signup', function (d) {
        if (!on('auth') || !beginAuth('signup'))
            return;
        var u = d.user, own = u.owner, mine = (own && own.on) ? own : null;
        signupDraft = { name: u.name, surname: u.surname, patr: u.patr, phone: u.phone, email: u.email };
        render();
        API.post('/api/auth/register/', { surname: u.surname, name: u.name, patronymic: u.patr, phone: u.phone, email: u.email, password: d.password }).then(function (j) {
            if (!j?.id)
                throw new Error('Сервер не вернул данные аккаунта');
            signupDraft = null;
            ownCall('take', null);
            consentReset('signup');
            const submit = mine?.status === 'pending';
            if (mine && submit) {
                mine.status = 'draft';
                mine.sentAt = '';
            }
            setUser(j, mine);
            if (!queuedLogout) {
                if (mine)
                    emit('registered', { owner: mine, submit }); /* документы владельца отправит api/owner.js */
                toast('Аккаунт создан');
            }
        }).catch(function (e) {
            state.authMode = 'new';
            state.gate = e instanceof Error ? e.message : 'Не удалось создать аккаунт';
            say(e);
        }).finally(function () {
            finishAuth();
            if (!state.user && state.tab === 'account' && state.authMode === 'new')
                render();
        });
    });
    ev('login', function (d) {
        if (!on('auth') || !beginAuth('login'))
            return;
        API.post('/api/auth/login/', { email: d.email, password: d.password })
            .then(function (j) { setUser(j); if (!queuedLogout)
            toast('Вы вошли'); }).catch(say).finally(finishAuth);
    });
    ev('passport', function (d) {
        const user = state.user;
        if (!on('auth') || !user)
            return;
        const serverBooking = on('bookings');
        API.put('/api/me/passport/', serverBooking ? { pid: d.pid } : { pid: d.pid, passport: d.passport }).then(function (j) {
            if (state.user !== user)
                return;
            if (!j)
                throw new Error('Сервер не вернул паспортные данные');
            user.pid = j.pid_masked || (serverBooking ? null : user.pid);
            user.identityVerified = j.identity_verified === true;
            user.passport = j.passport_masked || (serverBooking ? null : user.passport);
            if (serverBooking) {
                state.gate = '';
                toast('Идентификационный номер сохранён');
            }
            render();
        }).catch(function (e) { if (state.user !== user)
            return; user.pid = null; user.passport = null; render(true); say(e); });
    });
    return { guestHtml: guestHtml, passportCard: passportCard, needAccount: needAccount, needPassport: needPassport };
})();
