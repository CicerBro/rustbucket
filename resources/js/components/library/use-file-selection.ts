import { useState } from 'react';

import { selectionAfterRemoval, type Selection } from '@/components/library/file-selection';

export function useFileSelection() {
    const [selection, setSelection] = useState<Selection>(() => ({ page: 1, ids: new Set(), pageVersion: 0 }));

    function changePage(page: number) {
        setSelection((current) => ({ page, ids: new Set(), pageVersion: current.pageVersion + 1 }));
    }

    function clear() {
        setSelection((current) => ({ ...current, ids: new Set() }));
    }

    function toggle(id: number, checked: boolean) {
        setSelection((current) => {
            const ids = new Set(current.ids);
            if (checked) ids.add(id);
            else ids.delete(id);
            return { ...current, ids };
        });
    }

    function selectAll(ids: number[]) {
        setSelection((current) => ({ ...current, ids: new Set(ids) }));
    }

    function remove(visibleIds: number[], removedIds: number[]) {
        setSelection((current) => selectionAfterRemoval(current, selection.pageVersion, visibleIds, removedIds));
    }

    return { page: selection.page, selected: selection.ids, changePage, clear, toggle, selectAll, remove };
}
