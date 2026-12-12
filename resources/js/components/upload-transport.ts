import { ApiError, requestJson } from '../lib/api.ts';
import type { PreviewKind } from './library/items';

const multipartLimit = 63 * 1024 * 1024;
const defaultRetryDelaySeconds = 60;
const maxRetries = 3;
const maxRetryWaitSeconds = 180;

export interface StoredFile {
    id: number;
    url: string | null;
    preview_kind: PreviewKind | null;
}

export interface UploadTransfer {
    source: File;
    isPublic: boolean;
    folderId: number | null;
    session?: string;
    requested?: { id: string; chunk_size: number; nextChunk: number };
}

interface OwnerSession {
    id: string;
    chunk_size: number;
    chunk_count: number;
    received_chunks: number[];
    completed: boolean;
}

interface UploadOptions {
    guest: boolean;
    requestUrl?: string;
    signal: AbortSignal;
    onProgress: (progress: number) => void;
    onWaiting: (seconds: number | null) => void;
}

export async function uploadFile(upload: UploadTransfer, options: UploadOptions): Promise<StoredFile | null> {
    const { source, isPublic, folderId } = upload;
    const { guest, requestUrl, signal } = options;
    signal.throwIfAborted();

    if (requestUrl) {
        await uploadForRequest(upload, requestUrl, options);
        return null;
    }

    if (guest) {
        await requestJson('/uploads/guest', {
            method: 'POST',
            body: formWithFile(source, source.name),
            signal,
        });
        return null;
    }

    if (source.size <= multipartLimit) {
        const form = formWithFile(source, source.name);
        form.set('is_public', isPublic ? '1' : '0');
        if (folderId !== null) form.set('folder_id', String(folderId));
        return requestJson<StoredFile>('/library/files', { method: 'POST', body: form, signal });
    }

    return uploadForOwner(upload, options);
}

async function uploadForOwner(upload: UploadTransfer, options: UploadOptions) {
    const { source, isPublic, folderId } = upload;
    const { signal, onProgress } = options;
    const requestWithRetry = retryThrottledRequests(options);
    let session: OwnerSession | undefined;

    if (upload.session) {
        try {
            session = await requestWithRetry<OwnerSession>(`/library/uploads/${upload.session}`);
        } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 404) throw error;
            signal.throwIfAborted();
        }
    }
    if (!session) {
        session = await requestJson<OwnerSession>('/library/uploads', {
            method: 'POST',
            body: { name: source.name, size: source.size, is_public: isPublic, folder_id: folderId },
            signal,
        });
        upload.session = session.id;
    }

    const sessionUrl = `/library/uploads/${session.id}`;
    if (!session.completed) {
        const received = new Set(session.received_chunks);
        for (let index = 0; index < session.chunk_count; index += 1) {
            const start = index * session.chunk_size;
            const end = Math.min(start + session.chunk_size, source.size);
            if (!received.has(index)) {
                const chunk = source.slice(start, end);
                await requestWithRetry(`${sessionUrl}/chunks/${index}`, {
                    method: 'PUT',
                    body: formWithFile(chunk, source.name),
                });
            }
            onProgress(Math.floor((end / source.size) * 98));
        }
    }

    onProgress(99);
    return requestWithRetry<StoredFile>(`${sessionUrl}/completion`, { method: 'POST' });
}

async function uploadForRequest(upload: UploadTransfer, url: string, options: UploadOptions) {
    const { source } = upload;
    const { signal, onProgress } = options;
    if (!upload.requested) {
        const session = await requestJson<{ id: string; chunk_size: number }>(url, {
            method: 'POST',
            body: { name: source.name, size: source.size },
            signal,
        });
        upload.requested = { ...session, nextChunk: 0 };
    }

    const session = upload.requested;
    const requestWithRetry = retryThrottledRequests(options);
    const chunkCount = Math.ceil(source.size / session.chunk_size);
    for (let index = session.nextChunk; index < chunkCount; index += 1) {
        const start = index * session.chunk_size;
        const end = Math.min(start + session.chunk_size, source.size);
        onProgress(Math.floor((start / source.size) * 98));
        const form = formWithFile(source.slice(start, end), source.name);
        form.set('index', String(index));
        form.set('id', session.id);
        await requestWithRetry(url, { method: 'PUT', body: form });
        session.nextChunk = index + 1;
    }

    onProgress(99);
    await requestWithRetry(url, { method: 'PATCH', body: { id: session.id } });
}

function retryThrottledRequests({ signal, onWaiting }: UploadOptions) {
    let retries = 0;
    let waitSeconds = 0;

    return async function <T = void>(path: string, options?: Parameters<typeof requestJson>[1]): Promise<T> {
        for (;;) {
            signal.throwIfAborted();
            try {
                return await requestJson<T>(path, { ...options, signal });
            } catch (error) {
                if (!(error instanceof ApiError) || error.status !== 429 || retries >= maxRetries) throw error;

                const delay = Math.max(1, error.retryAfterSeconds ?? defaultRetryDelaySeconds);
                if (waitSeconds + delay > maxRetryWaitSeconds) throw error;
                retries += 1;
                waitSeconds += delay;
                onWaiting(delay);
                try {
                    await wait(delay * 1000, signal);
                } finally {
                    onWaiting(null);
                }
            }
        }
    };
}

function wait(milliseconds: number, signal: AbortSignal) {
    signal.throwIfAborted();
    return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', abort);
            resolve();
        }, milliseconds);
        function abort() {
            clearTimeout(timer);
            reject(signal.reason);
        }
        signal.addEventListener('abort', abort, { once: true });
    });
}

function formWithFile(file: Blob, name: string) {
    const form = new FormData();
    form.set('file', file, name);
    return form;
}
