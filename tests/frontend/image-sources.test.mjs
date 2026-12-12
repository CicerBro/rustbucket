import assert from 'node:assert/strict';
import test from 'node:test';

import { previewSources } from '../../resources/js/components/library/image-sources.ts';

const sources = { original: '/preview', thumbnail: '/thumbnail' };

test('HEIF previews never load the original, including after a thumbnail failure', () => {
    for (const type of ['image/heic', 'image/heif', 'image/heif-sequence', 'image/heic-sequence', 'IMAGE/HEIC']) {
        for (const grid of [true, false]) {
            assert.deepEqual(previewSources(sources, type, grid), ['/thumbnail']);
            assert.deepEqual(previewSources({ ...sources, thumbnail: null }, type, grid), []);
        }
    }
});

test('other image formats retain the gallery and detail fallback order', () => {
    assert.deepEqual(previewSources(sources, 'image/jpeg', true), ['/thumbnail', '/preview']);
    assert.deepEqual(previewSources(sources, 'image/png'), ['/preview', '/thumbnail']);
});
