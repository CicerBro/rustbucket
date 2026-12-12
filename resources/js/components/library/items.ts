import { requestJson } from '@/lib/api';

export const collections = {
    files: { title: 'Files', singular: 'file', action: 'Upload files' },
    snippets: { title: 'Snippets', singular: 'snippet', action: 'New snippet' },
    'short-links': { title: 'Short links', singular: 'short link', action: 'Shorten a URL' },
} as const;

export type Collection = keyof typeof collections;

type Item = { id: number; url: string | null; created_at: string };
export type Tag = { id: number; name: string };
export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf';
export type PreviewFile = Item & {
    name: string;
    mime_type: string;
    size: number;
    is_public: boolean;
    preview_kind: PreviewKind | null;
};
export type FileItem = PreviewFile & { tags: Tag[] };
export type SnippetItem = Item & { title: string; language: string; is_public: boolean; preview_url: string };
export type ShortLinkItem = Item & { identifier: string; destination: string; expires_at: string | null };
export type LibraryItem = FileItem | SnippetItem | ShortLinkItem;
export type SnippetDetail = SnippetItem & { content: string };
export type Language = { token: string; name: string; extensions: string[] };

type CollectionItems = {
    files: FileItem;
    snippets: SnippetItem;
    'short-links': ShortLinkItem;
};

export type ItemPage<T = LibraryItem> = { data: T[]; current_page: number; last_page: number; total: number };

export function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

export function itemName(item: PreviewFile | SnippetItem | ShortLinkItem) {
    if ('name' in item) return item.name;
    if ('title' in item) return item.title;
    return `/l/${item.identifier}`;
}

export function fetchItemPage<C extends Collection>(collection: C, query: string) {
    return requestJson<ItemPage<CollectionItems[C]>>(`/library/${collection}?${query}`);
}

export async function fetchTags() {
    const tags: Tag[] = [];
    for (let page = 1; ; page += 1) {
        const result = await requestJson<{ data: Tag[]; last_page: number }>(`/library/tags?page=${page}`);
        tags.push(...result.data);
        if (page >= result.last_page) return tags;
    }
}
