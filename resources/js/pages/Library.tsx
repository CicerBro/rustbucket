import { Head } from '@inertiajs/react';
import {
    CircleCheckIcon,
    ClockIcon,
    CodeIcon,
    CopyIcon,
    LinkIcon,
    PencilIcon,
    PlusIcon,
    Trash2Icon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { DeleteItem } from '@/components/library/delete-item';
import { ItemEditor } from '@/components/library/item-editor';
import {
    collections,
    errorMessage,
    fetchItemPage,
    itemName,
    type Collection,
    type ItemPage,
    type ShortLinkItem,
    type SnippetItem,
} from '@/components/library/items';
import { ManagerBrowser } from '@/components/library/manager-browser';
import { ManagerPagination } from '@/components/library/manager-list';
import { VisibilityBadge } from '@/components/library/visibility-badge';
import { VisibilityButton } from '@/components/library/visibility-button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

import AppLayout from '@/layouts/app-layout';

import { notifyCopied } from '@/lib/toast';
import { cn } from '@/lib/utils';

type LibraryCollection = Exclude<Collection, 'files'>;
type CollectionItem = SnippetItem | ShortLinkItem;

const icons = { snippets: CodeIcon, 'short-links': LinkIcon };
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function Library({ collection }: { collection: LibraryCollection }) {
    const { title } = collections[collection];

    return (
        <AppLayout>
            <Head title={title} />
            <CollectionPanel key={collection} collection={collection} />
        </AppLayout>
    );
}

function CollectionPanel({ collection }: { collection: LibraryCollection }) {
    const [page, setPage] = useState(1);
    const [refresh, setRefresh] = useState(0);
    const [loaded, setLoaded] = useState<{ key: string; result?: ItemPage<CollectionItem>; error?: string }>();
    const [editor, setEditor] = useState<{ item: CollectionItem | null } | null>(null);
    const [deletion, setDeletion] = useState<CollectionItem | null>(null);
    const [notice, setNotice] = useState('');
    const [copyError, setCopyError] = useState('');
    const query = `page=${page}`;
    const key = `${refresh}:${query}`;
    const visible = loaded?.key === key ? loaded : undefined;
    const result = visible?.result;
    const { title, singular, action } = collections[collection];
    const Icon = icons[collection];

    useEffect(() => {
        let active = true;
        void fetchItemPage(collection, query).then(
            (result) => {
                if (active) setLoaded({ key, result });
            },
            (failure: unknown) => {
                if (active) setLoaded({ key, error: errorMessage(failure) });
            },
        );
        return () => {
            active = false;
        };
    }, [collection, key, query]);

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

    function removed() {
        if (result?.data.length === 1 && page > 1) setPage(page - 1);
        setRefresh((value) => value + 1);
        setNotice('Deleted.');
        setDeletion(null);
    }

    return (
        <>
            <header className="flex flex-wrap items-end justify-between gap-4">
                <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
                <Button onClick={() => setEditor({ item: null })}>
                    <PlusIcon data-icon="inline-start" />
                    {action}
                </Button>
            </header>
            <ManagerBrowser
                label={`${title} browser`}
                footer={
                    result && (
                        <>
                            <span>
                                {result.total.toLocaleString()} {result.total === 1 ? singular : title.toLowerCase()}
                            </span>
                            <ManagerPagination page={result} label={title} onChange={setPage} />
                        </>
                    )
                }
            >
                <p className={notice ? 'border-b px-4 py-2 text-sm text-muted-foreground' : 'sr-only'} role="status">
                    {notice}
                </p>
                {copyError && (
                    <div className="p-4">
                        <Alert variant="destructive">
                            <AlertDescription>{copyError}</AlertDescription>
                        </Alert>
                    </div>
                )}
                {!visible ? (
                    <div
                        className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground"
                        role="status"
                    >
                        <Spinner /> Loading {title.toLowerCase()}…
                    </div>
                ) : visible.error ? (
                    <div className="p-4">
                        <Alert variant="destructive">
                            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                                <span>{visible.error}</span>
                                <Button variant="outline" size="sm" onClick={() => setRefresh((value) => value + 1)}>
                                    Retry
                                </Button>
                            </AlertDescription>
                        </Alert>
                    </div>
                ) : result?.data.length ? (
                    <Table className="table-fixed">
                        <TableCaption className="sr-only">Your {title.toLowerCase()}</TableCaption>
                        <TableHeader className="bg-muted/40">
                            <TableRow>
                                <TableHead scope="col" className="pl-4">
                                    Name
                                </TableHead>
                                <TableHead scope="col" className="hidden w-27 @md:table-cell">
                                    Status
                                </TableHead>
                                <TableHead scope="col" className="hidden w-32 @xl:table-cell">
                                    Created
                                </TableHead>
                                <TableHead
                                    scope="col"
                                    className={cn('pr-4 text-right', collection === 'snippets' ? 'w-37' : 'w-30')}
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
                                        <TableHead scope="row" className="py-1.5 pl-4 whitespace-normal">
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary-text">
                                                    <Icon aria-hidden="true" className="size-4" />
                                                </span>
                                                <div className="flex min-w-0 flex-col items-start gap-0.5">
                                                    <ItemName item={item} name={name} />
                                                    <span
                                                        className="max-w-full truncate text-xs font-normal text-muted-foreground"
                                                        title={detail}
                                                    >
                                                        {detail}
                                                    </span>
                                                    <span className="text-xs font-normal text-muted-foreground @md:hidden">
                                                        {status}
                                                    </span>
                                                </div>
                                            </div>
                                        </TableHead>
                                        <TableCell className="hidden @md:table-cell">
                                            {'is_public' in item ? (
                                                <VisibilityBadge isPublic={item.is_public} />
                                            ) : status === 'Expired' ? (
                                                <Badge variant="outline">
                                                    <ClockIcon data-icon="inline-start" /> Expired
                                                </Badge>
                                            ) : (
                                                <Badge variant="success">
                                                    <CircleCheckIcon data-icon="inline-start" /> Active
                                                </Badge>
                                            )}
                                        </TableCell>
                                        <TableCell className="hidden text-muted-foreground @xl:table-cell">
                                            <time dateTime={item.created_at}>
                                                {date.format(new Date(item.created_at))}
                                            </time>
                                        </TableCell>
                                        <TableCell className="px-3">
                                            <div className="flex items-center justify-end gap-0.5">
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
                                                        aria-label={`Copy link for ${name}`}
                                                        title="Copy link"
                                                        onClick={() => {
                                                            if (item.url) void copyUrl(item.url);
                                                        }}
                                                    >
                                                        <CopyIcon aria-hidden="true" />
                                                    </Button>
                                                )}
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label={`Edit ${name}`}
                                                    title={`Edit ${singular}`}
                                                    onClick={() => setEditor({ item })}
                                                >
                                                    <PencilIcon aria-hidden="true" />
                                                </Button>
                                                <Button
                                                    variant="ghost-destructive"
                                                    size="icon-sm"
                                                    aria-label={`Delete ${name}`}
                                                    title={`Delete ${singular}`}
                                                    onClick={() => setDeletion(item)}
                                                >
                                                    <Trash2Icon aria-hidden="true" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                ) : (
                    <Empty className="min-h-64">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <Icon />
                            </EmptyMedia>
                            <EmptyTitle>No {title.toLowerCase()} yet</EmptyTitle>
                            <EmptyDescription>
                                {collection === 'snippets'
                                    ? 'Create a snippet to save and share code.'
                                    : 'Create a short link for a URL you want to share.'}
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                )}
            </ManagerBrowser>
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
                    id={deletion.id}
                    name={itemName(deletion)}
                    close={() => setDeletion(null)}
                    onDeleted={removed}
                />
            )}
        </>
    );
}

function ItemName({ item, name }: { item: CollectionItem; name: string }) {
    const className = 'w-full cursor-pointer wrap-anywhere underline-offset-3 hover:underline';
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

function describeItem(item: CollectionItem) {
    if ('language' in item) return { detail: item.language, status: item.is_public ? 'Public' : 'Private' };
    const expired = item.expires_at && new Date(item.expires_at).getTime() <= Date.now();
    return { detail: item.destination, status: expired ? 'Expired' : 'Active' };
}
