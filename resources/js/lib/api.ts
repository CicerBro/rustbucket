export class ApiError extends Error {
    readonly status: number;
    readonly fields: Record<string, string[]>;
    readonly retryAfterSeconds?: number;

    constructor(status: number, message: string, fields: Record<string, string[]> = {}, retryAfterSeconds?: number) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.fields = fields;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

interface RequestOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
}

export async function requestJson<T = void>(
    path: string,
    { method = 'GET', body, signal }: RequestOptions = {},
): Promise<T> {
    const headers = new Headers({ Accept: 'application/json' });
    const csrf = document.cookie.split('; ').find((cookie) => cookie.startsWith('XSRF-TOKEN='));
    if (method !== 'GET' && csrf) {
        headers.set('X-XSRF-TOKEN', decodeURIComponent(csrf.slice('XSRF-TOKEN='.length)));
    }

    const formData = body instanceof FormData;
    if (body !== undefined && !formData) {
        headers.set('Content-Type', 'application/json');
    }

    const response = await fetch(path, {
        method,
        headers,
        credentials: 'same-origin',
        signal,
        body: formData ? body : JSON.stringify(body),
    });

    if (response.status === 204) {
        return undefined as T;
    }

    if (response.ok && response.headers.get('content-type')?.includes('json')) {
        return (await response.json()) as T;
    }

    const error = response.headers.get('content-type')?.includes('json')
        ? ((await response.json().catch(() => undefined)) as
              | { message?: string; errors?: Record<string, string[]> }
              | undefined)
        : undefined;
    throw new ApiError(
        response.status,
        error?.message ?? (response.status === 401 ? 'Please sign in again.' : 'The request could not be completed.'),
        error?.errors,
        retryAfterSeconds(response.headers.get('retry-after')),
    );
}

function retryAfterSeconds(value: string | null) {
    if (value === null) return undefined;
    if (/^\d+$/.test(value)) return Number(value);
    const seconds = Math.ceil((Date.parse(value) - Date.now()) / 1000);
    return Number.isFinite(seconds) ? Math.max(0, seconds) : undefined;
}
