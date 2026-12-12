import { Head, Link, router } from '@inertiajs/react';
import {
    Copy,
    Download,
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
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';

import { setFileDragPreview } from '@/components/library/file-drag-preview';
import { FileFolderEditor } from '@/components/library/file-folder-editor';
import { FileOpen } from '@/components/library/file-open';
import { FileTagEditor } from '@/components/library/file-tag-editor';
import { FileTypeIcon } from '@/components/library/file-type-icon';
import { FileUploadDialog } from '@/components/library/file-upload-dialog';
import { addFileToFolder, foldersEndpoint, type Folder } from '@/components/library/folders';
import { ItemEditor } from '@/components/library/item-editor';
import { errorMessage, fetchTags, type FileItem, type Tag } from '@/components/library/items';
import { ManagerBrowser, ManagerItemMenu } from '@/components/library/manager-browser';
import {
    AddExistingFiles,
    FolderEditor,
    ManagerConfirmation,
    ManagerError,
} from '@/components/library/manager-dialogs';
import { ManagerPagination, useManagerPage } from '@/components/library/manager-list';
import { VisibilityBadge } from '@/components/library/visibility-badge';
import { Badge } from '@/components/ui/badge';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenuGroup, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import AppLayout from '@/layouts/app-layout';
import { ApiError, requestJson } from '@/lib/api';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';

const filesPage = '/dashboard/files';
const filesEndpoint = '/library/files';
const fileDragType = 'application/x-rustbucket-files';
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
    const draggingFileIds = useRef<number[]>([]);
    const [dropFolderId, setDropFolderId] = useState<number>();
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
    const canDragFiles = folders.length > 0 && !loading && !pendingAction;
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

    function startFileDrag(event: DragEvent<HTMLTableRowElement>, file: FileItem) {
        const { currentTarget: row, target, dataTransfer } = event;
        if (!canDragFiles || !(target instanceof Node) || !row.contains(target)) return;

        const ids = selected.has(file.id) ? selectedIds : [file.id];
        draggingFileIds.current = ids;
        dataTransfer.clearData();
        dataTransfer.effectAllowed = 'move';
        dataTransfer.setData(fileDragType, 'files');

        setFileDragPreview(dataTransfer, ids.length > 1 ? `${ids.length} files` : file.name);
    }

    function endFileDrag() {
        draggingFileIds.current = [];
        setDropFolderId(undefined);
    }

    function acceptsFileDrag(event: DragEvent) {
        return canDragFiles && draggingFileIds.current.length > 0 && event.dataTransfer.types.includes(fileDragType);
    }

    function dropFiles(event: DragEvent, folder: Folder) {
        if (!acceptsFileDrag(event)) return;
        event.preventDefault();
        const ids = draggingFileIds.current;
        endFileDrag();

        void runAction(async () => {
            const results = await Promise.allSettled(ids.map((id) => addFileToFolder(folder.id, id)));
            const addedIds = ids.filter((_, index) => results[index].status === 'fulfilled');
            const failed = results.find((result) => result.status === 'rejected');
            if (addedIds.length) refreshAfterFilesRemoved(addedIds);
            if (failed) {
                toast.add({
                    title: addedIds.length ? `Added ${countLabel(addedIds.length, 'file')}` : 'Could not add files',
                    description: addedIds.length
                        ? 'Try dragging the remaining files again.'
                        : errorMessage(failed.reason),
                    type: 'error',
                });
            } else {
                toast.add({
                    title: `Added ${countLabel(addedIds.length, 'file')} to folder`,
                    description: folder.name,
                    type: 'success',
                });
            }
        });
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
        return (
            <div className="flex items-center justify-end gap-0.5">
                {zipEnabled && <DownloadAction href={`${endpoint}/archive`} label={`Download ${folder.name} as ZIP`} />}
                <ManagerItemMenu label={`Actions for ${folder.name}`}>
                    <DropdownMenuGroup>
                        <DropdownMenuItem onClick={rename}>
                            <Pencil /> Rename folder
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={pendingAction} onClick={() => share(true)}>
                            {folder.share_token ? (
                                <>
                                    <Copy /> Copy public link
                                </>
                            ) : (
                                <>
                                    <Globe /> Make public and copy link
                                </>
                            )}
                        </DropdownMenuItem>
                        {folder.share_token && (
                            <DropdownMenuItem disabled={pendingAction} onClick={() => share(false)}>
                                <Lock /> Make private
                            </DropdownMenuItem>
                        )}
                    </DropdownMenuGroup>
                </ManagerItemMenu>
                <Button
                    variant="ghost-destructive"
                    size="icon-sm"
                    aria-label={`Delete ${folder.name}`}
                    title="Delete folder"
                    onClick={deleteFolder}
                >
                    <Trash2 />
                </Button>
            </div>
        );
    }

    function fileActions(file: FileItem) {
        const endpoint = `${filesEndpoint}/${file.id}`;
        return (
            <div className="flex items-center justify-end gap-0.5">
                <DownloadAction href={`${endpoint}/download`} label={`Download ${file.name}`} />
                <ManagerItemMenu label={`Actions for ${file.name}`}>
                    <DropdownMenuGroup>
                        <DropdownMenuItem onClick={() => setEditor({ kind: 'rename-file', file })}>
                            <Pencil /> Rename file
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setEditor({ kind: 'file-folder', file })}>
                            <FolderPlus /> Add to folder
                        </DropdownMenuItem>
                        {activeFolder && (
                            <DropdownMenuItem
                                disabled={pendingAction}
                                onClick={() =>
                                    void runAction(async () => {
                                        await requestJson(`${foldersEndpoint}/${activeFolder.id}/files/${file.id}`, {
                                            method: 'DELETE',
                                        });
                                        refreshAfterFilesRemoved([file.id]);
                                        toast.add({
                                            title: 'Removed from folder',
                                            description: file.name,
                                            type: 'success',
                                        });
                                    })
                                }
                            >
                                <X /> Remove from folder
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuItem disabled={!tags} onClick={() => setEditor({ kind: 'tags', file })}>
                            <Tags /> Manage tags
                        </DropdownMenuItem>
                        <DropdownMenuItem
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
                        </DropdownMenuItem>
                        {file.url && (
                            <DropdownMenuItem onClick={() => void copy(file.url ?? '')}>
                                <Copy /> Copy public link
                            </DropdownMenuItem>
                        )}
                    </DropdownMenuGroup>
                </ManagerItemMenu>
                <Button
                    variant="ghost-destructive"
                    size="icon-sm"
                    aria-label={`Delete ${file.name}`}
                    title="Delete file"
                    onClick={() => requestRemoval({ kind: 'files', ids: [file.id], name: file.name })}
                >
                    <Trash2 />
                </Button>
            </div>
        );
    }

    return (
        <>
            <Head title={activeFolder ? `${activeFolder.name} · Files` : 'Files'} />
            <header className="flex flex-wrap items-end justify-between gap-4">
                <div className="grid min-w-0 gap-2">
                    {activeFolder && (
                        <Breadcrumb aria-label="File location">
                            <BreadcrumbList className="flex-nowrap">
                                <BreadcrumbItem className="shrink-0">
                                    <BreadcrumbLink render={<Link href={filesPage} />}>Files</BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator />
                                <BreadcrumbItem className="min-w-0">
                                    <BreadcrumbPage className="truncate" title={activeFolder.name}>
                                        {activeFolder.name}
                                    </BreadcrumbPage>
                                </BreadcrumbItem>
                            </BreadcrumbList>
                        </Breadcrumb>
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

            <ManagerBrowser
                label="File browser"
                toolbar={
                    <>
                        <InputGroup className="min-w-0 basis-full @lg:basis-0 @lg:grow">
                            <InputGroupAddon>
                                <Search aria-hidden="true" />
                            </InputGroupAddon>
                            <InputGroupInput
                                type="search"
                                value={filename}
                                aria-label={activeFolder ? 'Search this folder' : 'Search files and folders'}
                                placeholder={activeFolder ? 'Search this folder' : 'Search files and folders'}
                                maxLength={255}
                                onChange={(event) => {
                                    setFilename(event.target.value);
                                    setFolderPage(1);
                                    changeFilePage(1);
                                }}
                            />
                        </InputGroup>
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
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
                                    <SelectGroup>
                                        {categories.map((option) => (
                                            <SelectItem key={option.value} value={option.value}>
                                                {option.label}
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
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
                                    <SelectGroup>
                                        {tagOptions.map((option) => (
                                            <SelectItem key={option.value} value={option.value}>
                                                {option.label}
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                </SelectContent>
                            </Select>
                            {filtered && (
                                <Button variant="ghost" size="sm" onClick={clearFilters}>
                                    <X data-icon="inline-start" /> Clear filters
                                </Button>
                            )}
                        </div>
                    </>
                }
                footer={
                    !loading &&
                    (filesResult?.page || foldersResult?.page) && (
                        <>
                            <span className="mr-auto">
                                {foldersResult?.page ? `${countLabel(foldersResult.page.total, 'folder')} · ` : ''}
                                {countLabel(filesResult?.page?.total ?? 0, 'file')}
                            </span>
                            <ManagerPagination page={foldersResult?.page} label="Folders" onChange={setFolderPage} />
                            <ManagerPagination page={filesResult?.page} label="Files" onChange={changeFilePage} />
                        </>
                    )
                }
            >
                {tagError && (
                    <p className="border-b px-4 py-2 text-sm text-destructive" role="alert">
                        Could not load tags. {tagError}
                    </p>
                )}
                {selectedIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-b bg-primary/8 px-4 py-2">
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
                    <div className="flex flex-wrap items-center gap-2 p-4">
                        <ManagerError message={loadError} />
                        <Button variant="outline" size="sm" onClick={refresh}>
                            Try again
                        </Button>
                    </div>
                )}
                {(files.length > 0 || folders.length > 0) && (
                    <Table className="table-fixed">
                        <TableCaption className="sr-only">
                            {activeFolder ? `Files in ${activeFolder.name}` : 'Folders and files at the root'}
                        </TableCaption>
                        <TableHeader className="bg-muted/40">
                            <TableRow>
                                <TableHead scope="col" className="w-9 pl-3 @sm:w-12 @sm:pl-4">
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
                                <TableHead scope="col" className="hidden w-23 text-right @lg:table-cell">
                                    Size
                                </TableHead>
                                <TableHead scope="col" className="hidden w-31 @2xl:table-cell">
                                    Added
                                </TableHead>
                                <TableHead scope="col" className="hidden w-27 @md:table-cell">
                                    Visibility
                                </TableHead>
                                <TableHead scope="col" className="w-27 pr-3 text-right @sm:w-30 @sm:pr-4">
                                    Actions
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {folders.map((folder) => (
                                <TableRow
                                    key={`folder-${folder.id}`}
                                    data-drop-target={dropFolderId === folder.id || undefined}
                                    className="data-[drop-target=true]:bg-primary/15"
                                    onDragOver={(event) => {
                                        if (!acceptsFileDrag(event)) return;
                                        event.preventDefault();
                                        event.dataTransfer.dropEffect = 'move';
                                        if (dropFolderId !== folder.id) setDropFolderId(folder.id);
                                    }}
                                    onDragLeave={(event) => {
                                        if (
                                            event.relatedTarget instanceof Node &&
                                            event.currentTarget.contains(event.relatedTarget)
                                        )
                                            return;
                                        setDropFolderId((current) => (current === folder.id ? undefined : current));
                                    }}
                                    onDrop={(event) => dropFiles(event, folder)}
                                >
                                    <TableCell />
                                    <TableHead scope="row" className="h-auto py-1.5">
                                        <Link
                                            href={`${filesPage}?folder_id=${folder.id}`}
                                            className="group/folder flex min-w-0 items-center gap-2.5"
                                            title={folder.name}
                                        >
                                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary-text">
                                                <FolderIcon aria-hidden="true" className="size-4.5" />
                                            </span>
                                            <span className="grid min-w-0">
                                                <span className="truncate group-hover/folder:underline group-hover/folder:underline-offset-3">
                                                    {folder.name}
                                                </span>
                                                <span className="text-xs font-normal text-muted-foreground @md:hidden">
                                                    {folder.share_token ? 'Public folder' : 'Private folder'}
                                                </span>
                                            </span>
                                        </Link>
                                    </TableHead>
                                    <TableCell className="hidden @lg:table-cell">
                                        <span className="sr-only">Folder</span>
                                    </TableCell>
                                    <AddedDate value={folder.created_at} />
                                    <TableCell className="hidden @md:table-cell">
                                        <VisibilityBadge isPublic={Boolean(folder.share_token)} />
                                    </TableCell>
                                    <TableCell className="px-1.5 @sm:px-3">{folderActions(folder)}</TableCell>
                                </TableRow>
                            ))}
                            {files.map((file) => (
                                <TableRow
                                    key={`file-${file.id}`}
                                    data-state={selected.has(file.id) ? 'selected' : undefined}
                                    className={canDragFiles ? 'cursor-grab active:cursor-grabbing' : undefined}
                                    title={canDragFiles ? 'Drag to a folder' : undefined}
                                    draggable={canDragFiles}
                                    onDragStart={(event) => startFileDrag(event, file)}
                                    onDragEnd={endFileDrag}
                                >
                                    <TableCell className="pl-3 @sm:pl-4">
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
                                    <TableHead scope="row" className="h-auto py-1.5">
                                        <div className="flex min-w-0 items-center gap-2.5">
                                            <FileTypeIcon name={file.name} mimeType={file.mime_type} />
                                            <div className="grid min-w-0 justify-items-start">
                                                <div className="min-w-0 max-w-full" title={file.name}>
                                                    <FileOpen
                                                        file={file}
                                                        onDeleted={() => refreshAfterFilesRemoved([file.id])}
                                                        className="block max-w-full truncate"
                                                    />
                                                </div>
                                                <p className="text-xs font-normal text-muted-foreground @lg:hidden">
                                                    {formatBytes(file.size)}
                                                    <span className="@md:hidden">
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
                                    <TableCell className="hidden text-right text-muted-foreground tabular-nums @lg:table-cell">
                                        {formatBytes(file.size)}
                                    </TableCell>
                                    <AddedDate value={file.created_at} />
                                    <TableCell className="hidden @md:table-cell">
                                        <VisibilityBadge isPublic={file.is_public} />
                                    </TableCell>
                                    <TableCell className="px-1.5 @sm:px-3">{fileActions(file)}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}

                {loading && (
                    <div
                        role="status"
                        className="flex min-h-44 items-center justify-center gap-2 text-sm text-muted-foreground"
                    >
                        <Spinner /> Loading files…
                    </div>
                )}
                {!loading && !loadError && !files.length && !folders.length && (
                    <Empty className="min-h-64">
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
                    </Empty>
                )}
            </ManagerBrowser>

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
        <TableCell className="hidden text-muted-foreground @2xl:table-cell">
            <time dateTime={value}>{date.format(new Date(value))}</time>
        </TableCell>
    );
}

function DownloadAction({ href, label }: { href: string; label: string }) {
    return (
        <a
            className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
            aria-label={label}
            title={label}
            href={href}
            download
        >
            <Download />
        </a>
    );
}
