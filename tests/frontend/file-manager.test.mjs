import assert from 'node:assert/strict';
import test from 'node:test';

import { completedFileIds, selectionAfterRemoval } from '../../resources/js/components/library/file-selection.ts';
import { mergeSelectedOptions, optionSearchPath } from '../../resources/js/components/library/selector-options.ts';

test('a partial folder move leaves the remaining files selected', () => {
    const ids = Array.from({ length: 30 }, (_, index) => index + 1);
    const selection = { page: 2, ids: new Set(ids), pageVersion: 4 };
    const added = ids.filter((id) => ![6, 18].includes(id));

    assert.deepEqual(selectionAfterRemoval(selection, 4, ids, added), {
        ...selection,
        ids: new Set([6, 18]),
    });
});

test('a partial deletion can retry only the remaining files', () => {
    const selected = [8, 3, 10, 4];
    const remaining = [3, 4];
    const completed = completedFileIds(selected, remaining);

    assert.deepEqual(completed, [8, 10]);
    assert.deepEqual(
        selectionAfterRemoval({ page: 1, ids: new Set(selected), pageVersion: 0 }, 0, selected, completed).ids,
        new Set(remaining),
    );
});

test('removing the final files from a later page returns to the previous page', () => {
    const selection = { page: 3, ids: new Set([8, 9]), pageVersion: 5 };

    assert.deepEqual(selectionAfterRemoval(selection, 5, [8, 9], [8, 9]), {
        page: 2,
        ids: new Set(),
        pageVersion: 6,
    });
    assert.deepEqual(selectionAfterRemoval(selection, 4, [1, 2], [1, 2]), selection);
});

test('selector searches request only the first page with an encoded search term', () => {
    assert.equal(optionSearchPath('/library/folders', '  '), '/library/folders?page=1');
    assert.equal(optionSearchPath('/library/tags', '  Art & Design  '), '/library/tags?page=1&q=Art+%26+Design');
});

test('selector results keep the current selection even when it falls outside the first page', () => {
    const selected = [{ id: 501, name: 'Selected folder' }];
    const firstPage = Array.from({ length: 50 }, (_, index) => ({ id: index + 1, name: `Folder ${index + 1}` }));

    assert.deepEqual(mergeSelectedOptions(selected, firstPage), [...selected, ...firstPage]);
    assert.deepEqual(mergeSelectedOptions(selected, [{ ...selected[0], name: 'Renamed folder' }]), [
        { id: 501, name: 'Renamed folder' },
    ]);
});
