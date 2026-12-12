import { Menu } from '@base-ui/react/menu';
import { Head, Link, router } from '@inertiajs/react';
import {
    ChevronRight,
    Copy,
    Download,
    Ellipsis,
    File as FileIcon,
    Folder as FolderIcon,
    FolderPlus,
    Globe,
    Lock,
    Pencil,
    Plus,
    Search,
    Tags,
    Trash2,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';

import { FileFolderEditor } from '@/components/library/file-folder-editor';
import { FileOpen } from '@/components/library/file-open';
import { FileTagEditor } from '@/components/library/file-tag-editor';
import { FileTypeIcon } from '@/components/library/file-type-icon';
import { FileUploadDialog } from '@/components/library/file-upload-dialog';
import { ItemEditor } from '@/components/library/item-editor';
import { errorMessage, fetchTags, type FileItem, type Tag } from '@/components/library/items';
import {
    AddExistingFiles,
    FolderEditor,
    ManagerConfirmation,
    ManagerError,
    foldersEndpoint,
    type Folder,
} from '@/components/library/manager-dialogs';
import { ManagerPagination, useManagerPage } from '@/components/library/manager-list';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import AppLayout from '@/layouts/app-layout';
import { ApiError, requestJson } from '@/lib/api';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';

const filesPage = '/dashboard/files';
const filesEndpoint = '/library/files';
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const categories = [
    { value: 'all', label: 'All types' },
    { value: 'images', label: 'Images' },
    { value: 'video', label: 'Video' },
    { value: 'audio', label: 'Audio' },
    { value: 'docs', label: 'Docs' },
    { value: 'other', label: 'Other' },
];

type Editor =
    | { kind: 'folder'; folder?: Folder }
    | { kind: 'rename-file' | 'tags' | 'file-folder'; file: FileItem }
    | { kind: 'add-existing'; folder: Folder };
type Removal = { kind: 'files'; ids: number[]; name?: string } | { kind: 'folder'; folder: Folder };

type Props = { folder: Folder | null; zip_enabled: boolean; max_file_bytes: number };

export default function Files(props: Props) {
    return (
        <AppLayout>
            <FileManager key={props.folder?.id ?? 'root'} {...props} />
        </AppLayout>
    );
}

function FileManager({ folder: initialFolder, zip_enabled: zipEnabled, max_file_bytes: maxFileBytes }: Props) {
    const [activeFolder, setActiveFolder] = useState(initialFolder);
    const [filePage, setFilePage] = useState(1);
    const [folderPage, setFolderPage] = useState(1);
    const [revision, setRevision] = useState(0);
    const [filename, setFilename] = useState('');
    const [category, setCategory] = useState('all');
    const [tagId, setTagId] = useState('all');
    const [tags, setTags] = useState<Tag[]>();
    const [tagError, setTagError] = useState('');
    const [selected, setSelected] = useState<Set<number>>(() => new Set());
    const [editor, setEditor] = useState<Editor>();
    const [removal, setRemoval] = useState<Removal>();
    const [removalError, setRemovalError] = useState('');
    const [removing, setRemoving] = useState(false);
    const [pendingAction, setPendingAction] = useState(false);
    const search = filename.trim();
    const filesFiltered = category !== 'all' || tagId !== 'all';
    const filtered = Boolean(search || filesFiltered);
    const fileQuery = new URLSearchParams({ page: String(filePage) });
    const folderQuery = new URLSearchParams({ page: String(folderPage) });
    if (activeFolder) fileQuery.set('folder_id', String(activeFolder.id));
    else fileQuery.set('unfiled', '1');
    if (search) {
        fileQuery.set('q', search);
        folderQuery.set('q', search);
    }
    if (category !== 'all') fileQuery.set('category', category);
    if (tagId !== 'all') fileQuery.set('tag_id', tagId);
    const showFolders = !activeFolder && !filesFiltered;
    const filesResult = useManagerPage<FileItem>(`${filesEndpoint}?${fileQuery}`, revision);
    const foldersResult = useManagerPage<Folder>(showFolders ? `${foldersEndpoint}?${folderQuery}` : null, revision);
    const files = filesResult?.page?.data ?? [];
    const folders = foldersResult?.page?.data ?? [];
    const selectedIds = files.filter((file) => selected.has(file.id)).map((file) => file.id);
    const allSelected = files.length > 0 && selectedIds.length === files.length;
    const loading = !filesResult || (showFolders && !foldersResult);
    const loadError = filesResult?.error || foldersResult?.error;
    const tagOptions = [
        { value: 'all', label: 'All tags' },
        ...(tags ?? []).map((tag) => ({ value: String(tag.id), label: tag.name })),
    ];
    const refresh = useCallback(() => setRevision((value) => value + 1), []);

    useEffect(() => {
        let active = true;
        void fetchTags().then(
            (items) => {
                if (active) setTags(items);
            },
            (failure: unknown) => {
                if (active) setTagError(errorMessage(failure));
            },
        );
        return () => {
            active = false;
        };
    }, []);

    function changeFilePage(page: number) {
        setFilePage(page);
        setSelected(new Set());
    }

    function clearFilters() {
        setFilename('');
        setCategory('all');
        setTagId('all');
        setFolderPage(1);
        changeFilePage(1);
    }

    function refreshAfterFilesRemoved(ids: number[]) {
        if (filePage > 1 && files.length > 0 && files.every((file) => ids.includes(file.id))) {
            changeFilePage(filePage - 1);
        } else {
            setSelected((previous) => {
                const next = new Set(previous);
                for (const id of ids) next.delete(id);
                return next;
            });
        }
        refresh();
    }

    function requestRemoval(item: Removal) {
        setRemovalError('');
        setRemoval(item);
    }

    async function confirmRemoval() {
        if (!removal || removing) return;
        setRemoving(true);
        setRemovalError('');
        try {
            if (removal.kind === 'folder') {
                await requestJson(`${foldersEndpoint}/${removal.folder.id}`, { method: 'DELETE' });
                if (activeFolder) router.visit(filesPage, { replace: true });
                else {
                    if (folderPage > 1 && folders.length === 1) setFolderPage(folderPage - 1);
                    refresh();
                }
                toast.add({ title: 'Folder deleted', type: 'success' });
            } else {
                const outcome = await requestJson<{ remaining_ids: number[] } | undefined>(filesEndpoint, {
                    method: 'DELETE',
                    body: { ids: removal.ids },
                });
                if (outcome) {
                    setRemoval({ ...removal, ids: outcome.remaining_ids });
                    setRemovalError('The deletion could not finish. Try again to delete the remaining files.');
                    const remaining = new Set(outcome.remaining_ids);
                    refreshAfterFilesRemoved(removal.ids.filter((id) => !remaining.has(id)));
                    return;
                }
                refreshAfterFilesRemoved(removal.ids);
                toast.add({ title: removal.ids.length === 1 ? 'File deleted' : 'Files deleted', type: 'success' });
            }
            setRemoval(undefined);
        } catch (failure) {
            if (failure instanceof ApiError && failure.status === 404) {
                setRemoval(undefined);
                setSelected(new Set());
                refresh();
                toast.add({
                    title: 'Selection changed',
                    description: 'Refresh your selection and try again.',
                    type: 'error',
                });
            } else {
                setRemovalError(errorMessage(failure));
            }
        } finally {
            setRemoving(false);
        }
    }

    async function runAction(action: () => Promise<void>) {
        if (pendingAction) return;
        setPendingAction(true);
        try {
            await action();
        } catch (failure) {
            toast.add({ title: 'Action failed', description: errorMessage(failure), type: 'error' });
        } finally {
            setPendingAction(false);
        }
    }

    async function copy(url: string) {
        try {
            await navigator.clipboard.writeText(url);
            notifyCopied();
        } catch {
            toast.add({ title: 'Could not copy the link', type: 'error' });
        }
    }

    function folderActions(folder: Folder, current = false) {
        const endpoint = `${foldersEndpoint}/${folder.id}`;
        const rename = () => setEditor({ kind: 'folder', folder });
        const deleteFolder = () => requestRemoval({ kind: 'folder', folder });
        const share = (makePublic: boolean) =>
            void runAction(async () => {
                if (makePublic) {
                    const link = await requestJson<{ token: string; url: string }>(`${endpoint}/share`, {
                        method: 'PUT',
                    });
                    if (current) setActiveFolder({ ...folder, share_token: link.token });
                    if (!folder.share_token) {
                        toast.add({
                            title: 'Folder is public',
                            description: 'The link lists its public files.',
                            type: 'success',
                        });
                    }
                    await copy(link.url);
                } else {
                    await requestJson(`${endpoint}/share`, { method: 'DELETE' });
                    if (current) setActiveFolder({ ...folder, share_token: null });
                    toast.add({ title: 'Folder is private', type: 'success' });
                }
                if (!current) refresh();
            });
        const menu = (
            <ItemMenu label={`Actions for ${folder.name}`}>
                {current && (
                    <MenuAction onClick={rename}>
                        <Pencil /> Rename folder
                    </MenuAction>
                )}
                {current && zipEnabled && (
                    <Menu.LinkItem className={menuItemClass} href={`${endpoint}/archive`} download>
                        <Download /> Download ZIP
                    </Menu.LinkItem>
                )}
                <MenuAction disabled={pendingAction} onClick={() => share(true)}>
                    {folder.share_token ? (
                        <>
                            <Copy /> Copy public link
                        </>
                    ) : (
                        <>
                            <Globe /> Make public and copy link
                        </>
                    )}
                </MenuAction>
                {folder.share_token && (
                    <MenuAction disabled={pendingAction} onClick={() => share(false)}>
                        <Lock /> Make private
                    </MenuAction>
                )}
                {current && (
                    <>
                        <Menu.Separator className="-mx-1 my-1 h-px bg-border" />
                        <MenuAction destructive onClick={deleteFolder}>
                            <Trash2 /> Delete folder
                        </MenuAction>
                    </>
                )}
            </ItemMenu>
        );
        if (current) return menu;

        return (
            <RowActions
                name={folder.name}
                downloadHref={zipEnabled ? `${endpoint}/archive` : undefined}
                onEdit={rename}
                onDelete={deleteFolder}
            >
                {menu}
            </RowActions>
        );
    }

    function fileActions(file: FileItem) {
        const endpoint = `${filesEndpoint}/${file.id}`;
        const menu = (
            <ItemMenu label={`Actions for ${file.name}`}>
                <MenuAction onClick={() => setEditor({ kind: 'file-folder', file })}>
                    <FolderPlus /> Add to folder
                </MenuAction>
                {activeFolder && (
                    <MenuAction
                        disabled={pendingAction}
                        onClick={() =>
                            void runAction(async () => {
                                await requestJson(`${foldersEndpoint}/${activeFolder.id}/files/${file.id}`, {
                                    method: 'DELETE',
                                });
                                refreshAfterFilesRemoved([file.id]);
                                toast.add({ title: 'Removed from folder', description: file.name, type: 'success' });
                            })
                        }
                    >
                        <X /> Remove from folder
                    </MenuAction>
                )}
                <MenuAction disabled={!tags} onClick={() => setEditor({ kind: 'tags', file })}>
                    <Tags /> Manage tags
                </MenuAction>
                <MenuAction
                    disabled={pendingAction}
                    onClick={() =>
                        void runAction(async () => {
                            const updated = await requestJson<FileItem>(endpoint, {
                                method: 'PATCH',
                                body: { is_public: !file.is_public },
                            });
                            refresh();
                            toast.add({
                                title: updated.is_public ? 'File is public' : 'File is private',
                                type: 'success',
                            });
                        })
                    }
                >
                    {file.is_public ? (
                        <>
                            <Lock /> Make private
                        </>
                    ) : (
                        <>
                            <Globe /> Make public
                        </>
                    )}
                </MenuAction>
                {file.url && (
                    <MenuAction onClick={() => void copy(file.url ?? '')}>
                        <Copy /> Copy public link
                    </MenuAction>
                )}
            </ItemMenu>
        );

        return (
            <RowActions
                name={file.name}
                downloadHref={`${endpoint}/download`}
                onEdit={() => setEditor({ kind: 'rename-file', file })}
                onDelete={() => requestRemoval({ kind: 'files', ids: [file.id], name: file.name })}
            >
                {menu}
            </RowActions>
        );
    }

    return (
        <>
            <Head title={activeFolder ? `${activeFolder.name} · Files` : 'Files'} />
            <header className="flex flex-wrap items-end justify-between gap-4">
                <div className="grid min-w-0 gap-2">
                    {activeFolder && (
                        <nav
                            aria-label="File location"
                            className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground"
                        >
                            <Link href={filesPage} className="shrink-0 hover:text-foreground">
                                Files
                            </Link>
                            <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
                            <span aria-current="page" className="truncate" title={activeFolder.name}>
                                {activeFolder.name}
                            </span>
                        </nav>
                    )}
                    <h1 className="font-heading text-3xl font-semibold tracking-tight wrap-anywhere sm:text-4xl">
                        {activeFolder?.name ?? 'Files'}
                    </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {activeFolder ? (
                        <>
                            <Button
                                variant="outline"
                                onClick={() => setEditor({ kind: 'add-existing', folder: activeFolder })}
                            >
                                <Plus data-icon="inline-start" /> Add existing files
                            </Button>
                            {folderActions(activeFolder, true)}
                        </>
                    ) : (
                        <Button variant="outline" onClick={() => setEditor({ kind: 'folder' })}>
                            <FolderPlus data-icon="inline-start" /> New folder
                        </Button>
                    )}
                    <FileUploadDialog
                        destination={{ id: activeFolder?.id ?? null, label: activeFolder?.name ?? 'Files' }}
                        maxFileBytes={maxFileBytes}
                        onFinished={refresh}
                        disabled={Boolean(editor || removal)}
                    />
                </div>
            </header>

            <section aria-label="File browser" className="min-w-0 rounded-xl border bg-card text-card-foreground">
                <div className="flex flex-wrap items-center gap-2 p-3">
                    <div className="relative min-w-48 flex-1">
                        <Search
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            type="search"
                            value={filename}
                            className="pl-9"
                            aria-label={activeFolder ? 'Search this folder' : 'Search files and folders'}
                            placeholder={activeFolder ? 'Search this folder' : 'Search files and folders'}
                            maxLength={255}
                            onChange={(event) => {
                                setFilename(event.target.value);
                                setFolderPage(1);
                                changeFilePage(1);
                            }}
                        />
                    </div>
                    <Select
                        items={categories}
                        value={category}
                        onValueChange={(value) => {
                            setCategory(value ?? 'all');
                            changeFilePage(1);
                        }}
                    >
                        <SelectTrigger aria-label="Filter by file type" className="min-w-26">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent alignItemWithTrigger={false}>
                            {categories.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select
                        items={tagOptions}
                        value={tagId}
                        disabled={!tags}
                        onValueChange={(value) => {
                            setTagId(value ?? 'all');
                            changeFilePage(1);
                        }}
                    >
                        <SelectTrigger aria-label="Filter by tag" className="max-w-40 min-w-24">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent alignItemWithTrigger={false}>
                            {tagOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                {tagError && (
                    <p className="px-3 pb-3 text-xs text-destructive" role="alert">
                        Could not load tags. {tagError}
                    </p>
                )}
                {selectedIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-t bg-muted/40 px-3 py-2">
                        <span className="mr-auto text-sm font-medium" role="status">
                            {selectedIds.length} selected
                        </span>
                        <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                            Clear selection
                        </Button>
                        <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => requestRemoval({ kind: 'files', ids: selectedIds })}
                        >
                            <Trash2 data-icon="inline-start" /> Delete selected
                        </Button>
                    </div>
                )}

                {loadError && (
                    <div className="flex flex-wrap items-center gap-2 border-t p-3">
                        <ManagerError message={loadError} />
                        <Button variant="outline" size="sm" onClick={refresh}>
                            Try again
                        </Button>
                    </div>
                )}
                <Table className="table-fixed border-t">
                    <TableCaption className="sr-only">
                        {activeFolder ? `Files in ${activeFolder.name}` : 'Folders and files at the root'}
                    </TableCaption>
                    <TableHeader className="bg-muted/50">
                        <TableRow>
                            <TableHead scope="col" className="w-10 pl-4 sm:w-12">
                                <Checkbox
                                    aria-label="Select all files on this page"
                                    checked={allSelected}
                                    indeterminate={!allSelected && selectedIds.length > 0}
                                    disabled={loading || files.length === 0}
                                    onCheckedChange={() =>
                                        setSelected(allSelected ? new Set() : new Set(files.map((file) => file.id)))
                                    }
                                />
                            </TableHead>
                            <TableHead scope="col">Name</TableHead>
                            <TableHead scope="col" className="hidden w-23 text-right md:table-cell">
                                Size
                            </TableHead>
                            <TableHead scope="col" className="hidden w-31 lg:table-cell">
                                Added
                            </TableHead>
                            <TableHead scope="col" className="hidden w-27 sm:table-cell">
                                Visibility
                            </TableHead>
                            <TableHead scope="col" className="w-30 pr-3 text-right sm:w-34">
                                Actions
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {folders.map((folder) => (
                            <TableRow key={`folder-${folder.id}`}>
                                <TableCell />
                                <TableHead scope="row" className="h-auto py-2.5">
                                    <Link
                                        href={`${filesPage}?folder_id=${folder.id}`}
                                        className="group/folder flex min-w-0 items-center gap-3"
                                        title={folder.name}
                                    >
                                        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-amber-500/25 bg-amber-500/8 text-amber-700 dark:text-amber-300">
                                            <FolderIcon aria-hidden="true" className="size-4.5" />
                                        </span>
                                        <span className="min-w-0 truncate group-hover/folder:underline group-hover/folder:underline-offset-3">
                                            {folder.name}
                                        </span>
                                    </Link>
                                    <p className="mt-0.5 ml-11 text-xs font-normal text-muted-foreground sm:hidden">
                                        {folder.share_token ? 'Public folder' : 'Private folder'}
                                    </p>
                                </TableHead>
                                <TableCell className="hidden md:table-cell">
                                    <span className="sr-only">Folder</span>
                                </TableCell>
                                <AddedDate value={folder.created_at} />
                                <TableCell className="hidden sm:table-cell">
                                    <Visibility isPublic={Boolean(folder.share_token)} />
                                </TableCell>
                                <TableCell className="px-1 sm:px-2">{folderActions(folder)}</TableCell>
                            </TableRow>
                        ))}
                        {files.map((file) => (
                            <TableRow
                                key={`file-${file.id}`}
                                data-state={selected.has(file.id) ? 'selected' : undefined}
                            >
                                <TableCell className="pl-4">
                                    <Checkbox
                                        checked={selected.has(file.id)}
                                        aria-label={`Select ${file.name}`}
                                        onCheckedChange={(checked) =>
                                            setSelected((previous) => {
                                                const next = new Set(previous);
                                                if (checked) next.add(file.id);
                                                else next.delete(file.id);
                                                return next;
                                            })
                                        }
                                    />
                                </TableCell>
                                <TableHead scope="row" className="h-auto py-2.5">
                                    <div className="flex min-w-0 items-center gap-3">
                                        <FileTypeIcon name={file.name} mimeType={file.mime_type} className="size-8" />
                                        <div className="grid min-w-0 justify-items-start">
                                            <div className="min-w-0 max-w-full" title={file.name}>
                                                <FileOpen
                                                    file={file}
                                                    onDeleted={() => refreshAfterFilesRemoved([file.id])}
                                                    className="block max-w-full truncate"
                                                />
                                            </div>
                                            <p className="text-xs font-normal text-muted-foreground md:hidden">
                                                {formatBytes(file.size)}
                                                <span className="sm:hidden">
                                                    {' · '}
                                                    {file.is_public ? 'Public' : 'Private'}
                                                </span>
                                            </p>
                                            {file.tags.length > 0 && (
                                                <div className="mt-1 flex min-w-0 max-w-full flex-wrap gap-1">
                                                    {file.tags.map((tag) => (
                                                        <Badge
                                                            key={tag.id}
                                                            variant="outline"
                                                            className="max-w-full font-normal"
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
                                <TableCell className="hidden text-right text-muted-foreground tabular-nums md:table-cell">
                                    {formatBytes(file.size)}
                                </TableCell>
                                <AddedDate value={file.created_at} />
                                <TableCell className="hidden sm:table-cell">
                                    <Visibility isPublic={file.is_public} />
                                </TableCell>
                                <TableCell className="px-1 sm:px-2">{fileActions(file)}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>

                {loading && (
                    <div
                        role="status"
                        className="flex items-center justify-center gap-2 border-t py-12 text-sm text-muted-foreground"
                    >
                        <Spinner /> Loading files…
                    </div>
                )}
                {!loading && !loadError && !files.length && !folders.length && (
                    <Empty className="border-t">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">{activeFolder ? <FolderIcon /> : <FileIcon />}</EmptyMedia>
                            <EmptyTitle>
                                {filtered
                                    ? 'No matching items'
                                    : activeFolder
                                      ? 'This folder is empty'
                                      : 'No files or folders yet'}
                            </EmptyTitle>
                            <EmptyDescription>
                                {filtered
                                    ? 'Try another search or clear the filters.'
                                    : activeFolder
                                      ? 'Upload files here or add existing files.'
                                      : 'Upload a file or create a folder to get started.'}
                            </EmptyDescription>
                        </EmptyHeader>
                        {filtered ? (
                            <Button variant="outline" size="sm" onClick={clearFilters}>
                                Clear filters
                            </Button>
                        ) : null}
                    </Empty>
                )}
                {!loading && (filesResult?.page || foldersResult?.page) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3 py-2.5 text-xs text-muted-foreground">
                        <span className="mr-auto">
                            {foldersResult?.page ? `${countLabel(foldersResult.page.total, 'folder')} · ` : ''}
                            {countLabel(filesResult?.page?.total ?? 0, 'file')}
                        </span>
                        <ManagerPagination page={foldersResult?.page} label="Folders" onChange={setFolderPage} />
                        <ManagerPagination page={filesResult?.page} label="Files" onChange={changeFilePage} />
                    </div>
                )}
            </section>

            {editor?.kind === 'folder' && (
                <FolderEditor
                    folder={editor.folder}
                    close={() => setEditor(undefined)}
                    onSaved={(folder) => {
                        if (activeFolder?.id === folder.id) setActiveFolder(folder);
                        if (!editor.folder) clearFilters();
                        setEditor(undefined);
                        refresh();
                        toast.add({ title: editor.folder ? 'Folder renamed' : 'Folder created', type: 'success' });
                    }}
                />
            )}
            {editor?.kind === 'rename-file' && (
                <ItemEditor
                    collection="files"
                    item={editor.file}
                    close={() => setEditor(undefined)}
                    onSaved={() => {
                        setEditor(undefined);
                        refresh();
                    }}
                />
            )}
            {editor?.kind === 'file-folder' && (
                <FileFolderEditor
                    file={editor.file}
                    currentFolderId={activeFolder?.id}
                    close={() => setEditor(undefined)}
                    onAdded={() => {
                        if (!activeFolder) refreshAfterFilesRemoved([editor.file.id]);
                    }}
                />
            )}
            {editor?.kind === 'tags' && tags && (
                <FileTagEditor
                    file={editor.file}
                    tags={tags}
                    close={() => setEditor(undefined)}
                    onChanged={refresh}
                    onCreated={(tag) => {
                        setTags((previous) =>
                            previous?.some((existing) => existing.id === tag.id)
                                ? previous
                                : [...(previous ?? []), tag],
                        );
                    }}
                />
            )}
            {editor?.kind === 'add-existing' && (
                <AddExistingFiles folder={editor.folder} close={() => setEditor(undefined)} onAdded={refresh} />
            )}
            {removal && (
                <ManagerConfirmation
                    title={`Delete ${removal.kind === 'folder' ? removal.folder.name : (removal.name ?? countLabel(removal.ids.length, 'file'))}?`}
                    description={
                        removal.kind === 'folder'
                            ? 'Files in this folder will still be available in Files.'
                            : 'This permanently deletes the selected files and disables their public links.'
                    }
                    label={
                        removal.kind === 'folder' ? 'Delete folder' : `Delete ${countLabel(removal.ids.length, 'file')}`
                    }
                    error={removalError}
                    pending={removing}
                    close={() => setRemoval(undefined)}
                    onConfirm={() => void confirmRemoval()}
                />
            )}
        </>
    );
}

function countLabel(count: number, singular: string) {
    return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

function AddedDate({ value }: { value: string }) {
    return (
        <TableCell className="hidden text-muted-foreground lg:table-cell">
            <time dateTime={value}>{date.format(new Date(value))}</time>
        </TableCell>
    );
}

function Visibility({ isPublic }: { isPublic: boolean }) {
    return (
        <Badge variant={isPublic ? 'secondary' : 'outline'}>
            {isPublic ? <Globe data-icon="inline-start" /> : <Lock data-icon="inline-start" />}
            {isPublic ? 'Public' : 'Private'}
        </Badge>
    );
}

function RowActions({
    name,
    downloadHref,
    onEdit,
    onDelete,
    children,
}: {
    name: string;
    downloadHref?: string;
    onEdit: () => void;
    onDelete: () => void;
    children: ReactNode;
}) {
    return (
        <div className="flex items-center justify-end sm:gap-0.5">
            {downloadHref && (
                <a
                    className={buttonVariants({
                        variant: 'ghost',
                        size: 'icon-sm',
                        className: 'text-muted-foreground',
                    })}
                    aria-label={`Download ${name}`}
                    title="Download"
                    href={downloadHref}
                    download
                >
                    <Download />
                </a>
            )}
            <Button
                variant="ghost"
                size="icon-sm"
                className="text-yellow-700 hover:text-yellow-800 dark:text-yellow-400 dark:hover:text-yellow-300"
                aria-label={`Edit ${name}`}
                title="Edit"
                onClick={onEdit}
            >
                <Pencil />
            </Button>
            <Button
                variant="ghost"
                size="icon-sm"
                className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                aria-label={`Delete ${name}`}
                title="Delete"
                onClick={onDelete}
            >
                <Trash2 />
            </Button>
            {children}
        </div>
    );
}

const menuItemClass =
    'flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-highlighted:bg-muted data-disabled:opacity-45 [&>svg]:size-4';

function ItemMenu({ label, children }: { label: string; children: ReactNode }) {
    return (
        <Menu.Root>
            <Menu.Trigger render={<Button variant="ghost" size="icon-sm" aria-label={label} title={label} />}>
                <Ellipsis />
            </Menu.Trigger>
            <Menu.Portal>
                <Menu.Positioner align="end" sideOffset={4} className="z-40">
                    <Menu.Popup className="min-w-45 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none">
                        {children}
                    </Menu.Popup>
                </Menu.Positioner>
            </Menu.Portal>
        </Menu.Root>
    );
}

function MenuAction({
    destructive,
    ...props
}: {
    destructive?: boolean;
    children: ReactNode;
    onClick: () => void;
    disabled?: boolean;
}) {
    return <Menu.Item className={`${menuItemClass}${destructive ? ' text-destructive' : ''}`} {...props} />;
}
