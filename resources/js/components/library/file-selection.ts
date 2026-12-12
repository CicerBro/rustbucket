export type Selection = { page: number; ids: ReadonlySet<number>; pageVersion: number };

export function selectionAfterRemoval(
    selection: Selection,
    pageVersion: number,
    visibleIds: readonly number[],
    removedIds: readonly number[],
): Selection {
    const removed = new Set(removedIds);
    if (
        selection.pageVersion === pageVersion &&
        selection.page > 1 &&
        visibleIds.length > 0 &&
        visibleIds.every((id) => removed.has(id))
    ) {
        return { page: selection.page - 1, ids: new Set(), pageVersion: selection.pageVersion + 1 };
    }

    return { ...selection, ids: new Set([...selection.ids].filter((id) => !removed.has(id))) };
}

export function completedFileIds(requestedIds: readonly number[], remainingIds: readonly number[]) {
    const remaining = new Set(remainingIds);
    return requestedIds.filter((id) => !remaining.has(id));
}
