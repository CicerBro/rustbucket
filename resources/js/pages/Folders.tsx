import { Head } from '@inertiajs/react';
import {
    ChevronLeft,
    ChevronRight,
    Download,
    FileIcon,
    FolderIcon,
    Pencil,
    Plus,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

import { ButtonLink } from '@/components/button-link';
import { FileOpen } from '@/components/library/file-open';
import { VisibilityButton } from '@/components/library/visibility-button';
import { errorMessage, type FileItem } from '@/components/library/items';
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
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import AppLayout from '@/layouts/app-layout';
import { requestJson } from '@/lib/api';
import { formatBytes } from '@/lib/format-bytes';

type Folder = { id: number; name: string };
type Page<T> = { data: T[]; current_page: number; last_page: number };
type Loaded<T> = { url: string; version: number; page?: Page<T>; error?: string };

const foldersEndpoint = '/library/folders';

function usePageResult<T>(url: string, version: number) {
    const [result, setResult] = useState<Loaded<T>>();

    useEffect(() => {
        let current = true;
        void requestJson<Page<T>>(url).then(
            (page) => {
                if (current) setResult({ url, version, page });
            },
            (failure: unknown) => {
                if (current) setResult({ url, version, error: errorMessage(failure) });
            },
        );
        return () => {
            current = false;
        };
    }, [url, version]);

    return result?.url === url && result.version === version ? result : undefined;
}

export default function Folders({ zip_enabled: zipEnabled }: { zip_enabled: boolean }) {
    const [page, setPage] = useState(1);
    const [version, setVersion] = useState(0);
    const [selected, setSelected] = useState<Folder>();
    const [editor, setEditor] = useState<{ folder?: Folder }>();
    const result = usePageResult<Folder>(`${foldersEndpoint}?page=${page}`, version);

    function saved(folder: Folder) {
        setSelected(folder);
        setVersion((previous) => previous + 1);
        setEditor(undefined);
    }

    function deleted() {
        setSelected(undefined);
        if (result?.page?.data.length === 1 && page > 1) setPage(page - 1);
        setVersion((previous) => previous + 1);
    }

    return (
        <AppLayout>
            <Head title="Folders" />
            <header className="flex flex-wrap items-end justify-between gap-4">
                <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Folders</h1>
                <Button className="cursor-pointer" onClick={() => setEditor({})}>
                    <Plus data-icon="inline-start" /> New folder
                </Button>
            </header>
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]">
                <Card className="min-w-0">
                    <CardHeader>
                        <CardTitle>Your folders</CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-3">
                        <ResultState result={result} empty="Create a folder to organize your files." />
                        {result?.page && (
                            <>
                                <ul className="grid gap-1">
                                    {result.page.data.map((folder) => (
                                        <li key={folder.id} className="min-w-0">
                                            <Button
                                                variant={selected?.id === folder.id ? 'secondary' : 'ghost'}
                                                className="w-full cursor-pointer justify-start"
                                                aria-pressed={selected?.id === folder.id}
                                                onClick={() => setSelected(folder)}
                                            >
                                                <FolderIcon data-icon="inline-start" />
                                                <span className="min-w-0 truncate" title={folder.name}>
                                                    {folder.name}
                                                </span>
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                                <Pagination page={result.page} label="Folders" onChange={setPage} />
                            </>
                        )}
                    </CardContent>
                </Card>
                {selected && (
                    <FolderFiles
                        key={selected.id}
                        folder={selected}
                        zipEnabled={zipEnabled}
                        onRename={() => setEditor({ folder: selected })}
                        onDelete={deleted}
                    />
                )}
            </div>
            {editor && <FolderEditor folder={editor.folder} onClose={() => setEditor(undefined)} onSave={saved} />}
        </AppLayout>
    );
}

function FolderEditor({
    folder,
    onClose,
    onSave,
}: {
    folder?: Folder;
    onClose: () => void;
    onSave: (folder: Folder) => void;
}) {
    const [name, setName] = useState(folder?.name ?? '');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const title = folder ? 'Rename folder' : 'New folder';

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!name.trim() || pending) return;
        setPending(true);
        setError('');
        try {
            const result = await requestJson<Folder>(folder ? `${foldersEndpoint}/${folder.id}` : foldersEndpoint, {
                method: folder ? 'PATCH' : 'POST',
                body: { name: name.trim() },
            });
            onSave(result);
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setPending(false);
        }
    }

    return (
        <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                </DialogHeader>
                <form className="grid gap-4" onSubmit={(event) => void save(event)}>
                    <Field>
                        <FieldLabel htmlFor="folder-name">Name</FieldLabel>
                        <Input
                            id="folder-name"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            autoComplete="off"
                            maxLength={120}
                            required
                        />
                    </Field>
                    <ErrorMessage message={error} />
                    <DialogFooter>
                        <DialogClose
                            render={<Button className="cursor-pointer" variant="outline" disabled={pending} />}
                        >
                            Cancel
                        </DialogClose>
                        <Button type="submit" className="cursor-pointer" disabled={pending || !name.trim()}>
                            {folder ? 'Save name' : 'Create folder'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function FolderFiles({
    folder,
    zipEnabled,
    onRename,
    onDelete,
}: {
    folder: Folder;
    zipEnabled: boolean;
    onRename: () => void;
    onDelete: () => void;
}) {
    const [page, setPage] = useState(1);
    const [version, setVersion] = useState(0);
    const [adding, setAdding] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const endpoint = `${foldersEndpoint}/${folder.id}`;
    const result = usePageResult<FileItem>(`${endpoint}/files?page=${page}`, version);

    function refreshAfterRemove() {
        if (result?.page?.data.length === 1 && page > 1) setPage(page - 1);
        setVersion((previous) => previous + 1);
    }

    async function remove(file: FileItem) {
        setPending(true);
        setError('');
        try {
            await requestJson(`${endpoint}/files/${file.id}`, { method: 'DELETE' });
            refreshAfterRemove();
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setPending(false);
        }
    }

    async function deleteFolder() {
        setPending(true);
        setError('');
        try {
            await requestJson(endpoint, { method: 'DELETE' });
            onDelete();
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setPending(false);
        }
    }

    return (
        <Card className="min-w-0">
            <CardHeader className="flex flex-wrap items-center justify-between gap-3">
                <CardTitle className="min-w-0 break-words">{folder.name}</CardTitle>
                <div className="flex flex-wrap items-center gap-1">
                    <ButtonLink href={`/dashboard/files?upload_folder_id=${folder.id}#upload`} variant="outline">
                        <Upload data-icon="inline-start" /> Upload here
                    </ButtonLink>
                    <Button disabled={pending} className="cursor-pointer" onClick={() => setAdding(true)}>
                        <Plus data-icon="inline-start" /> Add files
                    </Button>
                    {zipEnabled && (
                        <a href={`${endpoint}/archive`} className={buttonVariants({ variant: 'outline' })}>
                            <Download data-icon="inline-start" /> Download ZIP
                        </a>
                    )}
                    <Button
                        variant="ghost"
                        size="icon"
                        className="cursor-pointer"
                        aria-label="Rename folder"
                        onClick={onRename}
                    >
                        <Pencil />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="cursor-pointer"
                        aria-label="Delete folder"
                        disabled={pending}
                        onClick={() => {
                            setError('');
                            setDeleting(true);
                        }}
                    >
                        <Trash2 />
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="grid gap-3">
                {!deleting && <ErrorMessage message={error} />}
                <ResultState result={result} empty="This folder is empty." />
                {result?.page && (
                    <>
                        <ul className="divide-y">
                            {result.page.data.map((file) => (
                                <li key={file.id} className="flex items-center gap-3 py-2">
                                    <FileIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                                    <FileOpen
                                        file={file}
                                        onDeleted={refreshAfterRemove}
                                        className="min-w-0 flex-1 truncate text-left hover:underline"
                                    />
                                    <span className="shrink-0 text-xs text-muted-foreground">
                                        {formatBytes(file.size)}
                                    </span>
                                    <VisibilityButton
                                        item={file}
                                        onChanged={() => setVersion((previous) => previous + 1)}
                                    />
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        className="cursor-pointer"
                                        aria-label={`Remove ${file.name} from folder`}
                                        disabled={pending}
                                        onClick={() => void remove(file)}
                                    >
                                        <X />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                        <Pagination page={result.page} label="Folder files" onChange={setPage} />
                    </>
                )}
            </CardContent>
            {adding && (
                <FilePicker
                    endpoint={endpoint}
                    onClose={() => setAdding(false)}
                    onAdd={() => setVersion((previous) => previous + 1)}
                    initialFiles={result?.page?.data ?? []}
                />
            )}
            <AlertDialog open={deleting} onOpenChange={(open) => !pending && setDeleting(open)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {folder.name}?</AlertDialogTitle>
                        <AlertDialogDescription>Your files will still be available in Files.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <ErrorMessage message={error} />
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            className="cursor-pointer"
                            disabled={pending}
                            onClick={() => void deleteFolder()}
                        >
                            Delete folder
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}

function FilePicker({
    endpoint,
    onClose,
    onAdd,
    initialFiles,
}: {
    endpoint: string;
    onClose: () => void;
    onAdd: () => void;
    initialFiles: FileItem[];
}) {
    const [text, setText] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [added, setAdded] = useState(() => new Set(initialFiles.map((file) => file.id)));
    const params = new URLSearchParams({ page: String(page), q: search });
    const result = usePageResult<FileItem>(`/library/files?${params}`, 0);

    function searchFiles(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPage(1);
        setSearch(text.trim());
    }

    async function add(file: FileItem) {
        setPending(true);
        setError('');
        try {
            await requestJson(`${endpoint}/files/${file.id}`, { method: 'PUT' });
            setAdded((previous) => new Set(previous).add(file.id));
            onAdd();
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setPending(false);
        }
    }

    return (
        <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
            <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>Add files</DialogTitle>
                    <DialogDescription>Choose files from your uploads.</DialogDescription>
                </DialogHeader>
                <form role="search" className="flex items-center gap-2" onSubmit={searchFiles}>
                    <Input
                        type="search"
                        aria-label="Search filenames"
                        placeholder="Search filenames"
                        value={text}
                        maxLength={255}
                        onChange={(event) => setText(event.target.value)}
                    />
                    <Button type="submit" variant="outline" className="cursor-pointer">
                        Search
                    </Button>
                </form>
                <ErrorMessage message={error} />
                <ResultState result={result} empty="No matching files." />
                {result?.page && (
                    <>
                        <ul className="max-h-[45dvh] divide-y overflow-y-auto" aria-label="Available files">
                            {result.page.data.map((file) => (
                                <li key={file.id} className="flex min-w-0 items-center gap-2 py-2">
                                    <span className="min-w-0 flex-1 truncate" title={file.name}>
                                        {file.name}
                                    </span>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="cursor-pointer"
                                        disabled={pending || added.has(file.id)}
                                        aria-label={`Add ${file.name} to folder`}
                                        onClick={() => void add(file)}
                                    >
                                        {added.has(file.id) ? 'Added' : 'Add'}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                        <Pagination page={result.page} label="Available files" onChange={setPage} />
                    </>
                )}
                <DialogFooter>
                    <DialogClose render={<Button className="cursor-pointer" disabled={pending} />}>Done</DialogClose>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function ErrorMessage({ message }: { message?: string }) {
    return message ? (
        <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
        </Alert>
    ) : null;
}

function ResultState<T>({ result, empty }: { result?: Loaded<T>; empty: string }) {
    if (!result) {
        return (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner /> Loading…
            </p>
        );
    }
    if (result.error) return <ErrorMessage message={result.error} />;
    return result.page?.data.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : null;
}

function Pagination({
    page,
    label,
    onChange,
}: {
    page: Pick<Page<unknown>, 'current_page' | 'last_page'>;
    label: string;
    onChange: (page: number) => void;
}) {
    if (page.last_page <= 1) return null;

    return (
        <nav aria-label={`${label} pagination`} className="flex items-center justify-end gap-2">
            <Button
                variant="outline"
                size="icon-sm"
                className="cursor-pointer"
                aria-label="Previous page"
                disabled={page.current_page <= 1}
                onClick={() => onChange(page.current_page - 1)}
            >
                <ChevronLeft />
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
                {page.current_page} / {page.last_page}
            </span>
            <Button
                variant="outline"
                size="icon-sm"
                className="cursor-pointer"
                aria-label="Next page"
                disabled={page.current_page >= page.last_page}
                onClick={() => onChange(page.current_page + 1)}
            >
                <ChevronRight />
            </Button>
        </nav>
    );
}
