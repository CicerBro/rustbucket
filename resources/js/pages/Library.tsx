import { Head, usePage } from '@inertiajs/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    CodeIcon,
    CopyIcon,
    DownloadIcon,
    FileIcon,
    LinkIcon,
    PencilIcon,
    PlusIcon,
    Trash2Icon,
    UploadIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ItemEditor, errorMessage } from '@/components/library/item-editor';
import {
    collections,
    fetchItemPage,
    itemName,
    type Collection,
    type ItemPage,
    type LibraryItem,
} from '@/components/library/items';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/button-link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import AppLayout from '@/layouts/app-layout';
import { requestJson } from '@/lib/api';
import { formatBytes } from '@/lib/format-bytes';

const kinds: Collection[] = ['files', 'snippets', 'short-links'];
const icons = { files: FileIcon, snippets: CodeIcon, 'short-links': LinkIcon };
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function Library() {
    const { url } = usePage();
    const requestedTab = new URL(url, 'http://localhost').searchParams.get('tab');
    const activeTab = kinds.find((kind) => kind === requestedTab) ?? 'files';

    return (
        <AppLayout>
            <Head title="Library" />
            <div className="flex min-w-0 flex-col gap-6">
                <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Library</h1>
                <Tabs key={activeTab} defaultValue={activeTab} className="min-w-0">
                    <TabsList aria-label="Library collections">
                        {kinds.map((kind) => {
                            const Icon = icons[kind];
                            return (
                                <TabsTrigger key={kind} value={kind}>
                                    <Icon data-icon="inline-start" />
                                    {collections[kind].title}
                                </TabsTrigger>
                            );
                        })}
                    </TabsList>
                    {kinds.map((kind) => (
                        <TabsContent key={kind} value={kind} className="min-w-0 pt-3">
                            <CollectionPanel collection={kind} />
                        </TabsContent>
                    ))}
                </Tabs>
            </div>
        </AppLayout>
    );
}

function CollectionPanel({ collection }: { collection: Collection }) {
    const [page, setPage] = useState(1);
    const [refresh, setRefresh] = useState(0);
    const [loaded, setLoaded] = useState<{ page: number; refresh: number; result?: ItemPage; error?: string }>();
    const [editor, setEditor] = useState<{ item: LibraryItem | null } | null>(null);
    const [deletion, setDeletion] = useState<LibraryItem | null>(null);
    const [notice, setNotice] = useState('');
    const [copyError, setCopyError] = useState('');
    const visible = loaded?.page === page && loaded.refresh === refresh ? loaded : undefined;
    const result = visible?.result;
    const { title, singular, action } = collections[collection];
    const Icon = icons[collection];

    useEffect(() => {
        let active = true;
        void fetchItemPage(collection, page).then(
            (result) => {
                if (active) setLoaded({ page, refresh, result });
            },
            (failure: unknown) => {
                if (active) setLoaded({ page, refresh, error: errorMessage(failure) });
            },
        );
        return () => {
            active = false;
        };
    }, [collection, page, refresh]);

    async function copyUrl(url: string) {
        setCopyError('');
        setNotice('');
        try {
            await navigator.clipboard.writeText(url);
            setNotice('Link copied.');
        } catch {
            setCopyError('Copy was unavailable. Open the link to copy its address.');
        }
    }

    return (
        <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
                <CardTitle>
                    {title}
                    {result ? ` (${result.total.toLocaleString()})` : ''}
                </CardTitle>
                {collection === 'files' ? (
                    <ButtonLink href="/">
                        <UploadIcon data-icon="inline-start" />
                        {action}
                    </ButtonLink>
                ) : (
                    <Button onClick={() => setEditor({ item: null })}>
                        <PlusIcon data-icon="inline-start" />
                        {action}
                    </Button>
                )}
            </CardHeader>
            <CardContent className="min-w-0">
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
                    <Table tabIndex={0}>
                        <TableCaption className="sr-only">Your {title.toLowerCase()}</TableCaption>
                        <TableHeader>
                            <TableRow>
                                <TableHead scope="col">Name</TableHead>
                                <TableHead scope="col" className="hidden sm:table-cell">
                                    Status
                                </TableHead>
                                <TableHead scope="col" className="hidden md:table-cell">
                                    Created
                                </TableHead>
                                <TableHead scope="col" className="text-right">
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
                                        <TableHead scope="row" className="py-2">
                                            <div className="flex items-center gap-2">
                                                <Icon
                                                    aria-hidden="true"
                                                    className="hidden size-4 shrink-0 text-muted-foreground sm:block"
                                                />
                                                <div className="flex min-w-0 max-w-28 flex-col gap-0.5 min-[380px]:max-w-36 sm:max-w-52 lg:max-w-72">
                                                    {item.url ? (
                                                        <a
                                                            href={item.url}
                                                            className="truncate hover:underline"
                                                            title={name}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                        >
                                                            {name}
                                                        </a>
                                                    ) : (
                                                        <span className="truncate" title={name}>
                                                            {name}
                                                        </span>
                                                    )}
                                                    <span
                                                        className="truncate text-xs font-normal text-muted-foreground"
                                                        title={detail}
                                                    >
                                                        {detail}
                                                    </span>
                                                    <span className="text-xs font-normal text-muted-foreground sm:hidden">
                                                        {status}
                                                    </span>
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
                                            <div className="flex justify-end gap-0.5">
                                                {'size' in item && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-sm"
                                                        aria-label={`Download ${name}`}
                                                        title="Download"
                                                        nativeButton={false}
                                                        render={<a href={`/library/files/${item.id}/download`} />}
                                                    >
                                                        <DownloadIcon />
                                                    </Button>
                                                )}
                                                {item.url && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-sm"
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
                                                    aria-label={`Edit ${name}`}
                                                    title="Edit"
                                                    onClick={() => setEditor({ item })}
                                                >
                                                    <PencilIcon />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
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
                            <EmptyTitle>No {title.toLowerCase()} yet</EmptyTitle>
                            <EmptyDescription>
                                {collection === 'files'
                                    ? 'Files uploaded from home appear here.'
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
                            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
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
            {deletion && (
                <DeleteItem
                    collection={collection}
                    item={deletion}
                    close={() => setDeletion(null)}
                    onDeleted={() => {
                        if (result?.data.length === 1 && page > 1) setPage(page - 1);
                        setRefresh((value) => value + 1);
                        setNotice('Deleted.');
                        setDeletion(null);
                    }}
                />
            )}
        </Card>
    );
}

function describeItem(item: LibraryItem) {
    if ('size' in item) return { detail: formatBytes(item.size), status: item.is_public ? 'Shared' : 'Private' };
    if ('language' in item) return { detail: item.language, status: item.is_public ? 'Shared' : 'Private' };
    const expired = item.expires_at && new Date(item.expires_at).getTime() <= Date.now();
    return { detail: item.destination, status: expired ? 'Expired' : 'Active' };
}

function DeleteItem({
    collection,
    item,
    close,
    onDeleted,
}: {
    collection: Collection;
    item: LibraryItem;
    close: () => void;
    onDeleted: () => void;
}) {
    const cancel = useRef<HTMLButtonElement>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const { singular } = collections[collection];

    async function remove() {
        if (pending) return;
        setPending(true);
        setError('');
        try {
            await requestJson(`/library/${collection}/${item.id}`, { method: 'DELETE' });
            onDeleted();
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setPending(false);
        }
    }

    return (
        <AlertDialog
            open
            onOpenChange={(open) => {
                if (!open && !pending) close();
            }}
        >
            <AlertDialogContent initialFocus={cancel}>
                <AlertDialogHeader>
                    <AlertDialogTitle>Delete this {singular}?</AlertDialogTitle>
                    <AlertDialogDescription className="break-all">
                        {itemName(item)} will be permanently deleted.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {error && (
                    <Alert variant="destructive">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel render={<Button ref={cancel} variant="outline" disabled={pending} />}>
                        Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction variant="destructive" disabled={pending} onClick={() => void remove()}>
                        {pending && <Spinner data-icon="inline-start" />}Delete
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
