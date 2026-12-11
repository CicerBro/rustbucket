import { requestJson } from '@/lib/api';

export const collections = {
    files: { title: 'Files', singular: 'file', action: 'Upload files' },
    snippets: { title: 'Snippets', singular: 'snippet', action: 'New snippet' },
    'short-links': { title: 'Short links', singular: 'short link', action: 'Shorten a URL' },
} as const;

export type Collection = keyof typeof collections;

type Item = { id: number; url: string | null; created_at: string };
export type FileItem = Item & { name: string; size: number; is_public: boolean };
export type SnippetItem = Item & { title: string; language: string; is_public: boolean };
export type ShortLinkItem = Item & { identifier: string; destination: string; expires_at: string | null };
export type LibraryItem = FileItem | SnippetItem | ShortLinkItem;
export type SnippetDetail = SnippetItem & { content: string };
export type Language = { token: string; name: string };

export type ItemPage = { data: LibraryItem[]; current_page: number; last_page: number; total: number };

export function itemName(item: LibraryItem) {
    if ('name' in item) return item.name;
    if ('title' in item) return item.title;
    return `/l/${item.identifier}`;
}

export function fetchItemPage(collection: Collection, page: number) {
    return requestJson<ItemPage>(`/library/${collection}?page=${page}`);
}
