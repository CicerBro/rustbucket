export type NamedOption = { id: number; name: string };

export function optionSearchPath(endpoint: string, search: string) {
    const query = new URLSearchParams({ page: '1' });
    const term = search.trim();
    if (term) query.set('q', term);
    return `${endpoint}?${query}`;
}

export function mergeSelectedOptions<T extends NamedOption>(selected: readonly T[], results: readonly T[]) {
    const options = new Map(selected.map((option) => [option.id, option]));
    for (const option of results) options.set(option.id, option);
    return [...options.values()];
}
