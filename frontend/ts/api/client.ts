/** Общий клиент Django API. Подключается до остальных файлов api/ и auth/. */
type MestoHttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface MestoApiError extends Error {
  status: number;
  data?: unknown;
}

var API = (function () {
  const cfg = (window.MESTO_CONFIG || {}).api;
  const base = (window.MESTO_CONFIG || {}).base || '';

  function on(area: string): boolean {
    return !!(cfg === true || (cfg && cfg[area]));
  }

  function csrf(): string {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  function field(value: unknown, name: string): unknown {
    return value !== null && typeof value === 'object'
      ? (value as Record<string, unknown>)[name]
      : undefined;
  }

  function req<T = unknown>(
    method: MestoHttpMethod, path: string, body: FormData, form: true
  ): Promise<T | null>;
  function req<T = unknown>(
    method: MestoHttpMethod, path: string, body?: unknown, form?: false, expectedStatus?: number
  ): Promise<T | null>;
  function req<T = unknown>(
    method: MestoHttpMethod, path: string, body?: unknown, form = false, expectedStatus?: number
  ): Promise<T | null> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const options: RequestInit = { method, credentials: 'same-origin', headers };

    if (expectedStatus !== undefined) options.redirect = 'error';
    if (method !== 'GET') headers['X-CSRFToken'] = csrf();
    if (body !== undefined) {
      if (form) {
        // Перегрузка req с form: true принимает только FormData.
        options.body = body as FormData;
      } else {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(body);
      }
    }

    return fetch(base + path, options).then(
      response => response.text().then(text => {
        let data: unknown = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          // Сохраняем прежнее поведение клиента для пустого или не-JSON ответа.
        }
        if (!response.ok || (expectedStatus !== undefined && response.status !== expectedStatus)) {
          const message = field(data, 'error') || field(data, 'detail')
            || ('Ошибка сервера ' + response.status);
          const error: MestoApiError = Object.assign(new Error(String(message)), {
            status: response.status,
            data
          });
          throw error;
        }
        // T описывает ожидаемый ответ; проверка его полей в runtime — задача потребителя.
        return data as T | null;
      }),
      () => {
        const error: MestoApiError = Object.assign(new Error('Нет связи с сервером'), {
          status: 0
        });
        throw error;
      }
    );
  }

  function ev<T = unknown>(name: string, fn: (detail: T) => void): void {
    document.addEventListener('mesto:' + name, event => {
      // События приложения отправляются функцией emit как CustomEvent.
      const detail: unknown = (event as CustomEvent<unknown>).detail;
      fn((detail || {}) as T);
    });
  }

  function say(error: unknown): void {
    const message = field(error, 'message');
    toast(message ? String(message) : 'Ошибка связи с сервером');
  }

  function soft(error: unknown): void {
    if (window.console) console.warn('[mesto-api]', field(error, 'message'));
  }

  function repaint(): void {
    if (state.tab === 'map' && !state.edit) refreshMap();
    else if (state.tab !== 'map') render();
  }

  function n2(value: string | number | null | undefined): number | null {
    return value === '' || value == null ? null : Number(String(value).replace(',', '.'));
  }

  return {
    on, req, ev, say, soft, repaint, n2,
    // Остальные JS-файлы пока самостоятельно добавляют сюда преобразователи ответов.
    map: {} as MestoResponseMappers,
    get<T = unknown>(path: string): Promise<T | null> {
      return req<T>('GET', path);
    },
    post<T = unknown>(path: string, body?: unknown): Promise<T | null> {
      return req<T>('POST', path, body === undefined ? {} : body);
    },
    put<T = unknown>(path: string, body?: unknown): Promise<T | null> {
      return req<T>('PUT', path, body);
    },
    del<T = unknown>(path: string): Promise<T | null> {
      return req<T>('DELETE', path);
    },
    upload<T = unknown>(path: string, body: FormData): Promise<T | null> {
      return req<T>('POST', path, body, true);
    }
  };
})();
