export const collections = {
    files: { title: 'Files', singular: 'file', action: 'Upload files' },
    snippets: { title: 'Snippets', singular: 'snippet', action: 'New snippet' },
    'short-links': { title: 'Short links', singular: 'short link', action: 'Shorten a URL' },
} as const;

export const filesEndpoint = '/library/files';
export const tagsEndpoint = '/library/tags';
export const fileCategories = [
    { value: 'all', label: 'All types' },
    { value: 'images', label: 'Images' },
    { value: 'video', label: 'Video' },
    { value: 'audio', label: 'Audio' },
    { value: 'docs', label: 'Docs' },
    { value: 'other', label: 'Other' },
];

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

export type ItemPage<T = LibraryItem> = { data: T[]; current_page: number; last_page: number; total: number };

export function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

export function itemName(item: PreviewFile | SnippetItem | ShortLinkItem) {
    if ('name' in item) return item.name;
    if ('title' in item) return item.title;
    return `/l/${item.identifier}`;
}
