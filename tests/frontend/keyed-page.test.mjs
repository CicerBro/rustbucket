import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

import { currentPageResult, requestPage } from '../../resources/js/lib/keyed-page.ts';

const message = (error) => error.message;

test('a delayed search hides the previous rows until its own rows arrive', async () => {
    let result;
    const accept = (settled) => {
        result = settled;
    };
    const firstSearch = { path: '/admin/users?search=Alex&page=1' };
    const firstPage = { data: [{ id: 1, name: 'Alex' }] };
    const cancelFirst = requestPage(firstSearch, async () => firstPage, accept, message, 0);
    await Promise.resolve();
    assert.deepEqual(currentPageResult(result, firstSearch)?.page, firstPage);
    cancelFirst();

    const secondSearch = { path: '/admin/users?search=Sam&page=1' };
    const response = Promise.withResolvers();
    const cancelSecond = requestPage(secondSearch, () => response.promise, accept, message, 0);
    assert.equal(currentPageResult(result, secondSearch), undefined);
    assert.equal(currentPageResult(result, { ...firstSearch }), undefined);

    const secondPage = { data: [{ id: 2, name: 'Sam' }] };
    response.resolve(secondPage);
    await Promise.resolve();
    assert.deepEqual(currentPageResult(result, secondSearch)?.page, secondPage);
    cancelSecond();
});

test('page changes abort the previous request and discard late responses', async () => {
    const settled = [];
    const accept = (result) => settled.push(result);
    const firstKey = { path: '/admin/users?search=Alex&page=1' };
    const response = Promise.withResolvers();
    let firstSignal;
    const cancelFirst = requestPage(
        firstKey,
        (signal) => {
            firstSignal = signal;
            return response.promise;
        },
        accept,
        message,
        0,
    );
    cancelFirst();
    assert.equal(firstSignal.aborted, true);

    const secondKey = { path: '/admin/users?search=Alex&page=2' };
    const secondPage = { data: [{ id: 31, name: 'Alex' }] };
    const cancelSecond = requestPage(secondKey, async () => secondPage, accept, message, 0);
    await Promise.resolve();
    response.resolve({ data: [{ id: 1, name: 'Alex' }] });
    await Promise.resolve();
    assert.deepEqual(settled, [{ key: secondKey, page: secondPage }]);
    cancelSecond();
});

test('load errors apply only to the current request', async () => {
    const settled = [];
    const accept = (result) => settled.push(result);
    const key = { path: '/library/quarantine/items?page=1' };
    const response = Promise.withResolvers();
    const cancel = requestPage(key, () => response.promise, accept, message, 0);
    cancel();
    response.reject(new Error('Aborted'));
    await Promise.resolve();
    assert.deepEqual(settled, []);

    const retryKey = { ...key };
    const cancelRetry = requestPage(
        retryKey,
        async () => {
            throw new Error('Try again');
        },
        accept,
        message,
        0,
    );
    await Promise.resolve();
    assert.equal(currentPageResult(settled[0], retryKey)?.error, 'Try again');
    assert.equal(currentPageResult(settled[0], key), undefined);
    cancelRetry();
});

test('a cancelled debounce does not start a request', async () => {
    let loaded = false;
    const cancel = requestPage(
        { path: '/library/files?q=old' },
        async () => {
            loaded = true;
        },
        () => assert.fail('A cancelled request cannot settle'),
        message,
        5,
    );
    cancel();
    await setTimeout(10);
    assert.equal(loaded, false);
});
