import assert from 'node:assert/strict';
import { test } from 'node:test';

import { uploadFile } from '../../resources/js/components/upload-transport.ts';
import { ApiError } from '../../resources/js/lib/api.ts';

const signedUrl = '/upload-request/token?signature=signed';
const ownerSessionUrl = '/library/uploads/session';
const ownerChunkSize = 33 * 1024 * 1024;
const now = Date.parse('2026-01-01T00:00:00Z');

function ownerTransfer() {
    const size = 64 * 1024 * 1024;
    return {
        source: {
            name: 'file.bin',
            size,
            slice(start, end) {
                if (start === 0) {
                    assert.equal(end, ownerChunkSize);
                    return new Blob(['first']);
                }
                assert.equal(start, ownerChunkSize);
                assert.equal(end, size);
                return new Blob(['last']);
            },
        },
        isPublic: true,
        folderId: 7,
    };
}

function signedTransfer() {
    return { source: new File(['firstlast'], 'file.bin'), isPublic: false, folderId: null };
}

function setup(t, fetch, overrides = {}) {
    const document = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: '' } });
    t.after(() => {
        if (document) Object.defineProperty(globalThis, 'document', document);
        else delete globalThis.document;
    });
    t.mock.method(globalThis, 'fetch', fetch);
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
    const waiting = [];
    return {
        waiting,
        options: {
            guest: false,
            signal: new AbortController().signal,
            onProgress: () => {},
            onWaiting: (seconds) => waiting.push(seconds),
            ...overrides,
        },
    };
}

function throttled(retryAfter) {
    return new Response(null, {
        status: 429,
        headers: retryAfter ? { 'Retry-After': retryAfter } : undefined,
    });
}

function flush() {
    return new Promise((resolve) => setImmediate(resolve));
}

for (const signed of [false, true]) {
    test(`${signed ? 'signed' : 'owner'} uploads retry the same chunk and finalization without restarting`, async (t) => {
        const transfer = signed ? signedTransfer() : ownerTransfer();
        const calls = [];
        const chunks = new Map();
        const files = [];
        const result = { id: 8, url: null, preview_kind: null };
        let chunkThrottled = false;
        let completionThrottled = false;
        const { options, waiting } = setup(
            t,
            async (path, { method, body }) => {
                if (method === 'POST' && path !== `${ownerSessionUrl}/completion`) {
                    calls.push('start');
                    assert.equal(path, signed ? signedUrl : '/library/uploads');
                    assert.deepEqual(JSON.parse(body), {
                        name: transfer.source.name,
                        size: transfer.source.size,
                        ...(signed ? {} : { is_public: true, folder_id: 7 }),
                    });
                    return Response.json({
                        id: 'session',
                        chunk_size: signed ? 5 : ownerChunkSize,
                        chunk_count: 2,
                        received_chunks: [],
                        completed: false,
                    });
                }
                if (method === 'PUT') {
                    const index = Number(signed ? body.get('index') : path.split('/').at(-1));
                    assert.equal(path, signed ? signedUrl : `${ownerSessionUrl}/chunks/${index}`);
                    if (signed) assert.equal(body.get('id'), 'session');
                    calls.push(`chunk:${index}`);
                    assert.equal(await body.get('file').text(), index === 0 ? 'first' : 'last');
                    if (!chunkThrottled) {
                        chunkThrottled = true;
                        return throttled('2');
                    }
                    chunks.set(index, await body.get('file').text());
                    return new Response(null, { status: 204 });
                }

                assert.equal(method, signed ? 'PATCH' : 'POST');
                assert.equal(path, signed ? signedUrl : `${ownerSessionUrl}/completion`);
                if (signed) assert.deepEqual(JSON.parse(body), { id: 'session' });
                calls.push('completion');
                if (!completionThrottled) {
                    completionThrottled = true;
                    return throttled(new Date(Date.now() + 3000).toUTCString());
                }
                files.push([...chunks.values()].join(''));
                return signed ? new Response(null, { status: 204 }) : Response.json(result);
            },
            { requestUrl: signed ? signedUrl : undefined },
        );

        const upload = uploadFile(transfer, options);
        await flush();
        assert.deepEqual(calls, ['start', 'chunk:0']);
        assert.deepEqual(waiting, [2]);

        t.mock.timers.tick(1999);
        await flush();
        assert.deepEqual(calls, ['start', 'chunk:0']);
        t.mock.timers.tick(1);
        await flush();
        assert.deepEqual(calls, ['start', 'chunk:0', 'chunk:0', 'chunk:1', 'completion']);
        assert.deepEqual(waiting, [2, null, 3]);

        t.mock.timers.tick(3000);
        assert.deepEqual(await upload, signed ? null : result);
        assert.deepEqual(calls, ['start', 'chunk:0', 'chunk:0', 'chunk:1', 'completion', 'completion']);
        assert.deepEqual(waiting, [2, null, 3, null]);
        assert.deepEqual(files, ['firstlast']);
    });
}

test('cancelling the throttle wait preserves the signed upload checkpoint', async (t) => {
    const transfer = signedTransfer();
    const controller = new AbortController();
    const calls = [];
    const { options, waiting } = setup(
        t,
        (_, { method, body }) => {
            if (method === 'POST') {
                calls.push('start');
                return Response.json({ id: 'session', chunk_size: 5 });
            }
            if (method === 'PUT') {
                calls.push(`chunk:${body.get('index')}`);
                if (calls.length === 3) return throttled('60');
            } else {
                calls.push('completion');
            }
            return new Response(null, { status: 204 });
        },
        { requestUrl: signedUrl, signal: controller.signal },
    );

    const upload = assert.rejects(uploadFile(transfer, options), { name: 'AbortError' });
    await flush();
    assert.deepEqual(waiting, [60]);
    controller.abort();
    await upload;

    t.mock.timers.tick(60_000);
    assert.deepEqual(calls, ['start', 'chunk:0', 'chunk:1']);
    await uploadFile(transfer, { ...options, signal: new AbortController().signal });
    assert.deepEqual(calls, ['start', 'chunk:0', 'chunk:1', 'chunk:1', 'completion']);
});

test('retrying a lost owner completion response skips chunks already cleared by the server', async (t) => {
    const transfer = { ...ownerTransfer(), session: 'session' };
    const calls = [];
    const file = { id: 8, url: null, preview_kind: null };
    let completed = false;
    const { options } = setup(t, (path, { method }) => {
        calls.push(method);
        if (method === 'GET') {
            assert.equal(path, ownerSessionUrl);
            return Response.json({
                id: 'session',
                chunk_size: ownerChunkSize,
                chunk_count: 2,
                received_chunks: completed ? [] : [0, 1],
                completed,
            });
        }
        assert.equal(path, `${ownerSessionUrl}/completion`);
        assert.equal(method, 'POST');
        if (completed) return Response.json(file);
        completed = true;
        throw new TypeError('Response lost');
    });

    await assert.rejects(uploadFile(transfer, options), /Response lost/);
    assert.deepEqual(await uploadFile(transfer, options), file);
    assert.deepEqual(calls, ['GET', 'POST', 'GET', 'POST']);
});

test('throttled chunks and finalization share a finite fallback budget', async (t) => {
    const calls = [];
    const { waiting, options } = setup(
        t,
        (_, { method, body }) => {
            if (method === 'POST') return Response.json({ id: 'session', chunk_size: 3 });
            if (method === 'PATCH') {
                calls.push('completion');
                return throttled();
            }
            const chunk = body.get('index');
            const firstAttempt = !calls.includes(chunk);
            calls.push(chunk);
            return firstAttempt ? throttled() : new Response(null, { status: 204 });
        },
        { requestUrl: signedUrl },
    );
    const upload = assert.rejects(uploadFile(signedTransfer(), options), { status: 429 });
    await flush();
    for (let index = 0; index < 3; index += 1) {
        assert.equal(calls.at(-1), String(index));
        t.mock.timers.tick(60_000);
        await flush();
    }
    await upload;
    assert.deepEqual(calls, ['0', '0', '1', '1', '2', '2', 'completion']);
    assert.deepEqual(waiting, [60, null, 60, null, 60, null]);
});

test('a Retry-After beyond the wait budget ends the attempt without an early retry', async (t) => {
    let chunks = 0;
    const { waiting, options } = setup(
        t,
        (_, { method }) => {
            if (method === 'POST') return Response.json({ id: 'session', chunk_size: 5 });
            assert.equal(method, 'PUT');
            chunks += 1;
            return throttled('181');
        },
        { requestUrl: signedUrl },
    );

    await assert.rejects(uploadFile(signedTransfer(), options), { status: 429, retryAfterSeconds: 181 });
    assert.equal(chunks, 1);
    assert.deepEqual(waiting, []);
});

test('non-idempotent starts surface active-session limits and connection errors without retrying', async (t) => {
    let calls = 0;
    const { waiting, options } = setup(t, () => {
        calls += 1;
        if (calls === 1) {
            return Response.json({ message: 'Finish an existing upload.' }, { status: 429 });
        }
        throw new TypeError('Connection lost');
    });

    await assert.rejects(uploadFile(ownerTransfer(), options), {
        name: ApiError.name,
        message: 'Finish an existing upload.',
        retryAfterSeconds: undefined,
    });
    assert.equal(calls, 1);
    await assert.rejects(uploadFile(signedTransfer(), { ...options, requestUrl: signedUrl }), /Connection lost/);
    assert.equal(calls, 2);
    assert.deepEqual(waiting, []);
});
