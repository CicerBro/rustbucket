export class ApiError extends Error {
    constructor(
        readonly status: number,
        message: string,
        readonly fields: Record<string, string[]> = {},
        readonly retryAfterSeconds?: number,
    ) {
        super(message);
        this.name = 'ApiError';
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
        response.headers.has('retry-after') ? Number(response.headers.get('retry-after')) : undefined,
    );
}
