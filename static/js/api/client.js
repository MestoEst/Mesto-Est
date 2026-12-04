"use strict";
var API = (function () {
    const cfg = (window.MESTO_CONFIG || {}).api;
    const base = (window.MESTO_CONFIG || {}).base || '';
    function on(area) {
        return !!(cfg === true || (cfg && cfg[area]));
    }
    function csrf() {
        const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
        return match ? decodeURIComponent(match[1]) : '';
    }
    function field(value, name) {
        return value !== null && typeof value === 'object'
            ? value[name]
            : undefined;
    }
    function req(method, path, body, form = false, expectedStatus) {
        const headers = { Accept: 'application/json' };
        const options = { method, credentials: 'same-origin', headers };
        if (expectedStatus !== undefined)
            options.redirect = 'error';
        if (method !== 'GET')
            headers['X-CSRFToken'] = csrf();
        if (body !== undefined) {
            if (form) {
                // Перегрузка req с form: true принимает только FormData.
                options.body = body;
            }
            else {
                headers['Content-Type'] = 'application/json';
                options.body = JSON.stringify(body);
            }
        }
        return fetch(base + path, options).then(response => response.text().then(text => {
            let data = null;
            try {
                data = text ? JSON.parse(text) : null;
            }
            catch {
                // Сохраняем прежнее поведение клиента для пустого или не-JSON ответа.
            }
            if (!response.ok || (expectedStatus !== undefined && response.status !== expectedStatus)) {
                const message = field(data, 'error') || field(data, 'detail')
                    || ('Ошибка сервера ' + response.status);
                const error = Object.assign(new Error(String(message)), {
                    status: response.status,
                    data
                });
                throw error;
            }
            // T описывает ожидаемый ответ; проверка его полей в runtime — задача потребителя.
            return data;
        }), () => {
            const error = Object.assign(new Error('Нет связи с сервером'), {
                status: 0
            });
            throw error;
        });
    }
    function ev(name, fn) {
        document.addEventListener('mesto:' + name, event => {
            // События приложения отправляются функцией emit как CustomEvent.
            const detail = event.detail;
            fn((detail || {}));
        });
    }
    function say(error) {
        const message = field(error, 'message');
        toast(message ? String(message) : 'Ошибка связи с сервером');
    }
    function soft(error) {
        if (window.console)
            console.warn('[mesto-api]', field(error, 'message'));
    }
    function repaint() {
        if (state.tab === 'map' && !state.edit)
            refreshMap();
        else if (state.tab !== 'map')
            render();
    }
    function n2(value) {
        return value === '' || value == null ? null : Number(String(value).replace(',', '.'));
    }
    return {
        on, req, ev, say, soft, repaint, n2,
        // Остальные JS-файлы пока самостоятельно добавляют сюда преобразователи ответов.
        map: {},
        get(path) {
            return req('GET', path);
        },
        post(path, body) {
            return req('POST', path, body === undefined ? {} : body);
        },
        put(path, body) {
            return req('PUT', path, body);
        },
        del(path) {
            return req('DELETE', path);
        },
        upload(path, body) {
            return req('POST', path, body, true);
        }
    };
})();
