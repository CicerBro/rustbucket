import { Head, usePage } from '@inertiajs/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    CodeIcon,
    CopyIcon,
    DownloadIcon,
    FileIcon,
    FolderPlusIcon,
    LinkIcon,
    PencilIcon,
    PlusIcon,
    TagsIcon,
    Trash2Icon,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DeleteItem } from '@/components/library/delete-item';
import { FileFolderEditor } from '@/components/library/file-folder-editor';
import { FileOpen } from '@/components/library/file-open';
import { FileTagEditor } from '@/components/library/file-tag-editor';
import { ItemEditor } from '@/components/library/item-editor';
import {
    collections,
    errorMessage,
    fetchItemPage,
    fetchTags,
    itemName,
    type Collection,
    type FileItem,
    type ItemPage,
    type LibraryItem,
    type Tag,
} from '@/components/library/items';
import { VisibilityButton } from '@/components/library/visibility-button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { UploadBox } from '@/components/upload-box';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';

const icons = { files: FileIcon, snippets: CodeIcon, 'short-links': LinkIcon };
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const fileCategories = [
    { value: 'all', label: 'All types' },
    { value: 'images', label: 'Images' },
    { value: 'video', label: 'Video' },
    { value: 'audio', label: 'Audio' },
    { value: 'docs', label: 'Docs' },
    { value: 'other', label: 'Other' },
];

export default function Library({
    collection,
    max_file_bytes: maxFileBytes,
}: {
    collection: Collection;
    max_file_bytes: number;
}) {
    const { title } = collections[collection];
    const { url } = usePage();
    const folderId = Number(new URL(url, 'http://localhost').searchParams.get('upload_folder_id'));
    const uploadFolderId = Number.isSafeInteger(folderId) && folderId > 0 ? folderId : undefined;

    return (
        <AppLayout>
            <Head title={title} />
            <header>
                <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
            </header>
            <CollectionPanel
                key={collection}
                collection={collection}
                maxFileBytes={maxFileBytes}
                uploadFolderId={uploadFolderId}
            />
        </AppLayout>
    );
}

function CollectionPanel({
    collection,
    maxFileBytes,
    uploadFolderId,
}: {
    collection: Collection;
    maxFileBytes: number;
    uploadFolderId?: number;
}) {
    const [page, setPage] = useState(1);
    const [refresh, setRefresh] = useState(0);
    const [loaded, setLoaded] = useState<{ key: string; result?: ItemPage; error?: string }>();
    const [editor, setEditor] = useState<{ item: LibraryItem | null } | null>(null);
    const [deletion, setDeletion] = useState<LibraryItem | null>(null);
    const [tagEditor, setTagEditor] = useState<FileItem | null>(null);
    const [folderEditor, setFolderEditor] = useState<FileItem | null>(null);
    const [tags, setTags] = useState<Tag[]>();
    const [tagLoadError, setTagLoadError] = useState('');
    const [tagReload, setTagReload] = useState(0);
    const [tagId, setTagId] = useState('all');
    const [category, setCategory] = useState('all');
    const [filename, setFilename] = useState('');
    const [notice, setNotice] = useState('');
    const [copyError, setCopyError] = useState('');
    const fileSearch = filename.trim();
    const filtered = Boolean(fileSearch || category !== 'all' || tagId !== 'all');
    const params = new URLSearchParams({ page: String(page) });
    if (fileSearch) params.set('q', fileSearch);
    if (category !== 'all') params.set('category', category);
    if (tagId !== 'all') params.set('tag_id', tagId);
    const query = params.toString();
    const key = `${refresh}:${query}`;
    const visible = loaded?.key === key ? loaded : undefined;
    const result = visible?.result;
    const { title, singular, action } = collections[collection];
    const Icon = icons[collection];

    useEffect(() => {
        if (collection !== 'files') return;

        let active = true;
        void fetchTags().then(
            (tags) => {
                if (!active) return;
                setTags(tags);
                setTagLoadError('');
            },
            (failure: unknown) => {
                if (active) setTagLoadError(errorMessage(failure));
            },
        );
        return () => {
            active = false;
        };
    }, [collection, tagReload]);

    useEffect(() => {
        let active = true;
        const timer = window.setTimeout(
            () => {
                void fetchItemPage(collection, query).then(
                    (result) => {
                        if (active) setLoaded({ key, result });
                    },
                    (failure: unknown) => {
                        if (active) setLoaded({ key, error: errorMessage(failure) });
                    },
                );
            },
            fileSearch ? 200 : 0,
        );
        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [collection, fileSearch, key, query]);

    async function copyUrl(url: string) {
        setCopyError('');
        setNotice('');
        try {
            await navigator.clipboard.writeText(url);
            notifyCopied();
        } catch {
            setCopyError('Copy was unavailable. Open the link to copy its address.');
        }
    }

    const refreshFiles = useCallback(() => {
        setPage(1);
        setRefresh((value) => value + 1);
    }, []);

    function removed() {
        if (result?.data.length === 1 && page > 1) setPage(page - 1);
        setRefresh((value) => value + 1);
        setNotice('Deleted.');
        setDeletion(null);
    }

    return (
        <>
            {collection === 'files' && (
                <Card id="upload" className="scroll-mt-6">
                    <CardHeader>
                        <CardTitle role="heading" aria-level={2}>
                            Upload files
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <UploadBox
                            maxFileBytes={maxFileBytes}
                            onUploaded={refreshFiles}
                            showFilesLink={false}
                            allowFolderSelection
                            initialFolderId={uploadFolderId}
                        />
                    </CardContent>
                </Card>
            )}
            <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                    <CardTitle role="heading" aria-level={2}>
                        {collection === 'files' ? 'Your files' : title}
                        {result ? ` (${result.total.toLocaleString()})` : ''}
                    </CardTitle>
                    {collection !== 'files' && (
                        <Button onClick={() => setEditor({ item: null })}>
                            <PlusIcon data-icon="inline-start" />
                            {action}
                        </Button>
                    )}
                </CardHeader>
                <CardContent className="min-w-0">
                    {collection === 'files' && (
                        <div className="mb-4 flex flex-wrap items-center gap-2">
                            <Input
                                type="search"
                                aria-label="Search filenames"
                                placeholder="Search filenames…"
                                className="w-full sm:w-48"
                                maxLength={255}
                                value={filename}
                                onChange={(event) => {
                                    setPage(1);
                                    setFilename(event.target.value);
                                }}
                            />
                            <Select
                                items={fileCategories}
                                value={category}
                                onValueChange={(value) => {
                                    setPage(1);
                                    setCategory(value ?? 'all');
                                }}
                            >
                                <SelectTrigger aria-label="File type" className="cursor-pointer">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {fileCategories.map(({ value, label }) => (
                                        <SelectItem className="cursor-pointer" key={value} value={value}>
                                            {label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <TagFilter
                                tags={tags ?? []}
                                selected={tagId}
                                onSelected={(tag) => {
                                    setPage(1);
                                    setTagId(tag);
                                }}
                            />
                        </div>
                    )}
                    {tagLoadError && (
                        <Alert variant="destructive" className="mb-4">
                            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                                <span>Could not load tags. {tagLoadError}</span>
                                <Button variant="outline" size="sm" onClick={() => setTagReload((value) => value + 1)}>
                                    Retry
                                </Button>
                            </AlertDescription>
                        </Alert>
                    )}
                    <p className="text-sm text-muted-foreground" role="status">
                        {notice}
                    </p>
                    {copyError && (
                        <Alert variant="destructive">
                            <AlertDescription>{copyError}</AlertDescription>
                        </Alert>
                    )}
                    {!visible ? (
                        <div
                            className="flex min-h-40 items-center justify-center gap-2 text-sm text-muted-foreground"
                            role="status"
                        >
                            <Spinner /> Loading {title.toLowerCase()}…
                        </div>
                    ) : visible.error ? (
                        <Alert variant="destructive">
                            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                                <span>{visible.error}</span>
                                <Button variant="outline" size="sm" onClick={() => setRefresh((value) => value + 1)}>
                                    Retry
                                </Button>
                            </AlertDescription>
                        </Alert>
                    ) : result?.data.length ? (
                        <Table tabIndex={0} className="table-fixed">
                            <TableCaption className="sr-only">Your {title.toLowerCase()}</TableCaption>
                            <TableHeader>
                                <TableRow>
                                    <TableHead scope="col">Name</TableHead>
                                    <TableHead scope="col" className="hidden w-24 sm:table-cell">
                                        Status
                                    </TableHead>
                                    <TableHead scope="col" className="hidden w-32 md:table-cell">
                                        Created
                                    </TableHead>
                                    <TableHead
                                        scope="col"
                                        className={
                                            collection === 'files'
                                                ? 'w-42 text-right sm:w-56'
                                                : collection === 'snippets'
                                                  ? 'w-34 text-right'
                                                  : 'w-27 text-right'
                                        }
                                    >
                                        Actions
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {result.data.map((item) => {
                                    const name = itemName(item);
                                    const { detail, status } = describeItem(item);
                                    return (
                                        <TableRow key={item.id}>
                                            <TableHead scope="row" className="py-2 whitespace-normal">
                                                <div className="flex items-center gap-2">
                                                    <Icon
                                                        aria-hidden="true"
                                                        className="hidden size-4 shrink-0 text-muted-foreground sm:block"
                                                    />
                                                    <div className="flex min-w-0 flex-col items-start gap-0.5">
                                                        <ItemName item={item} name={name} onDeleted={removed} />
                                                        <span
                                                            className="max-w-full truncate text-xs font-normal text-muted-foreground"
                                                            title={detail}
                                                        >
                                                            {detail}
                                                        </span>
                                                        <span className="text-xs font-normal text-muted-foreground sm:hidden">
                                                            {status}
                                                        </span>
                                                        {'tags' in item && item.tags.length > 0 && (
                                                            <div className="mt-1 flex flex-wrap gap-1">
                                                                {item.tags.map((tag) => (
                                                                    <Badge
                                                                        key={tag.id}
                                                                        variant="outline"
                                                                        className="max-w-full"
                                                                    >
                                                                        <span className="truncate" title={tag.name}>
                                                                            {tag.name}
                                                                        </span>
                                                                    </Badge>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </TableHead>
                                            <TableCell className="hidden sm:table-cell">
                                                <Badge
                                                    variant={
                                                        status === 'Private' || status === 'Expired'
                                                            ? 'outline'
                                                            : 'secondary'
                                                    }
                                                >
                                                    {status}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="hidden text-muted-foreground md:table-cell">
                                                <time dateTime={item.created_at}>
                                                    {date.format(new Date(item.created_at))}
                                                </time>
                                            </TableCell>
                                            <TableCell>
                                                <div className="flex flex-wrap justify-end gap-0.5">
                                                    {'size' in item && (
                                                        <>
                                                            <Button
                                                                variant="ghost"
                                                                size="icon-sm"
                                                                aria-label={`Add ${name} to folder`}
                                                                title="Add to folder"
                                                                onClick={() => setFolderEditor(item)}
                                                            >
                                                                <FolderPlusIcon />
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                size="icon-sm"
                                                                className="cursor-pointer"
                                                                aria-label={`Manage tags for ${name}`}
                                                                title="Manage tags"
                                                                disabled={!tags}
                                                                onClick={() => setTagEditor(item)}
                                                            >
                                                                <TagsIcon />
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                size="icon-sm"
                                                                className="cursor-pointer"
                                                                aria-label={`Download ${name}`}
                                                                title="Download"
                                                                nativeButton={false}
                                                                render={
                                                                    <a href={`/library/files/${item.id}/download`} />
                                                                }
                                                            >
                                                                <DownloadIcon />
                                                            </Button>
                                                        </>
                                                    )}
                                                    {'is_public' in item && (
                                                        <VisibilityButton
                                                            item={item}
                                                            onChanged={(visibility) =>
                                                                setLoaded((current) => {
                                                                    if (!current?.result) return current;
                                                                    return {
                                                                        ...current,
                                                                        result: {
                                                                            ...current.result,
                                                                            data: current.result.data.map((row) =>
                                                                                row.id === item.id
                                                                                    ? { ...row, ...visibility }
                                                                                    : row,
                                                                            ),
                                                                        },
                                                                    };
                                                                })
                                                            }
                                                        />
                                                    )}
                                                    {item.url && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            className="cursor-pointer"
                                                            aria-label={`Copy link for ${name}`}
                                                            title="Copy link"
                                                            onClick={() => {
                                                                if (item.url) void copyUrl(item.url);
                                                            }}
                                                        >
                                                            <CopyIcon />
                                                        </Button>
                                                    )}
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-sm"
                                                        className="cursor-pointer"
                                                        aria-label={`Edit ${name}`}
                                                        title="Edit"
                                                        onClick={() => setEditor({ item })}
                                                    >
                                                        <PencilIcon />
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-sm"
                                                        className="cursor-pointer"
                                                        aria-label={`Delete ${name}`}
                                                        title="Delete"
                                                        onClick={() => setDeletion(item)}
                                                    >
                                                        <Trash2Icon />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    ) : (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Icon />
                                </EmptyMedia>
                                <EmptyTitle>
                                    {filtered ? 'No matching files' : `No ${title.toLowerCase()} yet`}
                                </EmptyTitle>
                                <EmptyDescription>
                                    {filtered
                                        ? 'Try another filename or change the filters.'
                                        : collection === 'files'
                                          ? 'Upload files above to add them here.'
                                          : collection === 'snippets'
                                            ? 'Create a snippet to save and share code.'
                                            : 'Create a short link for a URL you want to share.'}
                                </EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    )}
                    {result && result.last_page > 1 && (
                        <nav
                            className="flex flex-wrap items-center justify-between gap-3 pt-4"
                            aria-label={`${title} pages`}
                        >
                            <p className="text-sm text-muted-foreground">
                                Page {result.current_page} of {result.last_page}
                            </p>
                            <div className="flex gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={page <= 1}
                                    onClick={() => setPage(page - 1)}
                                >
                                    <ChevronLeftIcon data-icon="inline-start" />
                                    Previous
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={page >= result.last_page}
                                    onClick={() => setPage(page + 1)}
                                >
                                    Next
                                    <ChevronRightIcon data-icon="inline-end" />
                                </Button>
                            </div>
                        </nav>
                    )}
                </CardContent>
                {editor && (
                    <ItemEditor
                        collection={collection}
                        item={editor.item}
                        close={() => setEditor(null)}
                        onSaved={() => {
                            if (!editor.item) setPage(1);
                            setRefresh((value) => value + 1);
                            setNotice(
                                editor.item
                                    ? 'Changes saved.'
                                    : `${singular.charAt(0).toUpperCase()}${singular.slice(1)} created.`,
                            );
                            setEditor(null);
                        }}
                    />
                )}
                {tagEditor && tags && (
                    <FileTagEditor
                        file={tagEditor}
                        tags={tags}
                        close={() => setTagEditor(null)}
                        onCreated={(tag) =>
                            setTags((current) => [...(current ?? []), tag].sort((a, b) => a.name.localeCompare(b.name)))
                        }
                        onChanged={() => setRefresh((value) => value + 1)}
                    />
                )}
                {folderEditor && <FileFolderEditor file={folderEditor} close={() => setFolderEditor(null)} />}
                {deletion && (
                    <DeleteItem
                        collection={collection}
                        id={deletion.id}
                        name={itemName(deletion)}
                        close={() => setDeletion(null)}
                        onDeleted={removed}
                    />
                )}
            </Card>
        </>
    );
}

function TagFilter({
    tags,
    selected,
    onSelected,
}: {
    tags: Tag[];
    selected: string;
    onSelected: (tag: string) => void;
}) {
    const options = [
        { value: 'all', label: 'All tags' },
        ...tags.map((tag) => ({ value: String(tag.id), label: tag.name })),
    ];

    return (
        <Select items={options} value={selected} onValueChange={(value) => onSelected(value ?? 'all')}>
            <SelectTrigger aria-label="Filter by tag" className="max-w-44 cursor-pointer">
                <SelectValue className="line-clamp-1 wrap-anywhere" />
            </SelectTrigger>
            <SelectContent>
                {options.map(({ value, label }) => (
                    <SelectItem className="cursor-pointer" key={value} value={value}>
                        <span className="max-w-40 truncate" title={label}>
                            {label}
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function ItemName({ item, name, onDeleted }: { item: LibraryItem; name: string; onDeleted: () => void }) {
    const className = 'w-full cursor-pointer wrap-anywhere underline-offset-3 hover:underline';
    if ('size' in item) {
        return <FileOpen file={item} onDeleted={onDeleted} className={className} />;
    }
    if ('preview_url' in item) {
        return (
            <a href={item.preview_url} className={className}>
                {name}
            </a>
        );
    }
    if (item.url) {
        return (
            <a href={item.url} className={className} target="_blank" rel="noreferrer">
                {name}
            </a>
        );
    }
    return <span className="wrap-anywhere">{name}</span>;
}

function describeItem(item: LibraryItem) {
    if ('size' in item) return { detail: formatBytes(item.size), status: item.is_public ? 'Shared' : 'Private' };
    if ('language' in item) return { detail: item.language, status: item.is_public ? 'Public' : 'Private' };
    const expired = item.expires_at && new Date(item.expires_at).getTime() <= Date.now();
    return { detail: item.destination, status: expired ? 'Expired' : 'Active' };
}
