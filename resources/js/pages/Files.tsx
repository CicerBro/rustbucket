import { Head, Link, router } from '@inertiajs/react';
import { File as FileIcon, Folder as FolderIcon, FolderPlus, Plus, Search, Trash2, X } from 'lucide-react';
import { useCallback, useState } from 'react';

import { FileFolderEditor } from '@/components/library/file-folder-editor';
import { FileActions, FolderActions } from '@/components/library/file-manager-menus';
import { FileOpen } from '@/components/library/file-open';
import { FileTagEditor } from '@/components/library/file-tag-editor';
import { FileTypeIcon } from '@/components/library/file-type-icon';
import { FileUploadDialog } from '@/components/library/file-upload-dialog';
import { foldersEndpoint, type Folder } from '@/components/library/folders';
import { ItemEditor } from '@/components/library/item-editor';
import { fileCategories, filesEndpoint, tagsEndpoint, type FileItem, type Tag } from '@/components/library/items';
import { ManagerBrowser } from '@/components/library/manager-browser';
import {
    AddExistingFiles,
    FolderEditor,
    ManagerConfirmation,
    ManagerError,
} from '@/components/library/manager-dialogs';
import { ManagerPagination, useManagerPage } from '@/components/library/manager-list';
import { SearchableSelect } from '@/components/library/searchable-select';
import { useFileDrag } from '@/components/library/use-file-drag';
import { useFileManagerActions } from '@/components/library/use-file-manager-actions';
import { useFileSelection } from '@/components/library/use-file-selection';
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
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/format-bytes';

const filesPage = '/dashboard/files';
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const allTags = { id: 0, name: 'All tags' };

type Editor =
    | { kind: 'folder'; folder?: Folder }
    | { kind: 'rename-file' | 'tags' | 'file-folder'; file: FileItem }
    | { kind: 'add-existing'; folder: Folder };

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
    const [folderPage, setFolderPage] = useState(1);
    const [revision, setRevision] = useState(0);
    const [filename, setFilename] = useState('');
    const [category, setCategory] = useState('all');
    const [tag, setTag] = useState<Tag | null>(null);
    const [editor, setEditor] = useState<Editor>();
    const selection = useFileSelection();
    const { page: filePage, selected, changePage: changeFilePage } = selection;
    const search = filename.trim();
    const filesFiltered = category !== 'all' || tag !== null;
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
    if (tag) fileQuery.set('tag_id', String(tag.id));
    const showFolders = !activeFolder && !filesFiltered;
    const filesResult = useManagerPage<FileItem>(`${filesEndpoint}?${fileQuery}`, revision, 180);
    const foldersResult = useManagerPage<Folder>(
        showFolders ? `${foldersEndpoint}?${folderQuery}` : null,
        revision,
        180,
    );
    const files = filesResult?.page?.data ?? [];
    const folders = foldersResult?.page?.data ?? [];
    const selectedIds = files.filter((file) => selected.has(file.id)).map((file) => file.id);
    const allSelected = files.length > 0 && selectedIds.length === files.length;
    const loading = !filesResult || (showFolders && !foldersResult);
    const loadError = filesResult?.error || foldersResult?.error;
    const refresh = useCallback(() => setRevision((value) => value + 1), []);

    function clearFilters() {
        setFilename('');
        setCategory('all');
        setTag(null);
        setFolderPage(1);
        changeFilePage(1);
    }

    function refreshAfterFilesRemoved(ids: number[]) {
        selection.remove(
            files.map((file) => file.id),
            ids,
        );
        refresh();
    }

    const actions = useFileManagerActions({
        refresh,
        clearSelection: selection.clear,
        onFilesRemoved: refreshAfterFilesRemoved,
        onFolderRemoved: () => {
            if (activeFolder) {
                router.visit(filesPage, { replace: true });
            } else {
                if (folderPage > 1 && folders.length === 1) setFolderPage(folderPage - 1);
                refresh();
            }
        },
        onFolderChanged: (folder) => {
            if (activeFolder?.id === folder.id) {
                setActiveFolder((current) => current && { ...current, share_token: folder.share_token });
            } else {
                refresh();
            }
        },
    });
    const { removal, requestRemoval } = actions;
    const canDragFiles = folders.length > 0 && !loading && !actions.pendingAction;
    const drag = useFileDrag({
        enabled: canDragFiles,
        selectedIds,
        onMoved: refreshAfterFilesRemoved,
        refresh,
        runAction: actions.runAction,
    });

    function folderActions(folder: Folder) {
        return (
            <FolderActions
                folder={folder}
                zipEnabled={zipEnabled}
                pending={actions.pendingAction}
                onRename={() => setEditor({ kind: 'folder', folder })}
                onDelete={() => requestRemoval({ kind: 'folder', folder })}
                onShare={(makePublic) => actions.shareFolder(folder, makePublic)}
            />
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
                            {folderActions(activeFolder)}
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
                                items={fileCategories}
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
                                        {fileCategories.map((option) => (
                                            <SelectItem key={option.value} value={option.value}>
                                                {option.label}
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                </SelectContent>
                            </Select>
                            <SearchableSelect
                                endpoint={tagsEndpoint}
                                label="Filter by tag"
                                searchLabel="Search tags"
                                placeholder="All tags"
                                value={tag}
                                defaultOption={allTags}
                                className="max-w-40 min-w-24"
                                emptyMessage="No tags yet"
                                onChange={(option) => {
                                    setTag(option);
                                    changeFilePage(1);
                                }}
                            />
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
                {selectedIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-b bg-primary/8 px-4 py-2">
                        <span className="mr-auto text-sm font-medium" role="status">
                            {selectedIds.length} selected
                        </span>
                        <Button size="sm" variant="ghost" onClick={selection.clear}>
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
                                            allSelected
                                                ? selection.clear()
                                                : selection.selectAll(files.map((file) => file.id))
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
                                    className="data-[drop-target=true]:bg-primary/15"
                                    {...drag.folderProps(folder)}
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
                                    onDragStart={(event) => drag.start(event, file)}
                                    onDragEnd={drag.end}
                                >
                                    <TableCell className="pl-3 @sm:pl-4">
                                        <Checkbox
                                            checked={selected.has(file.id)}
                                            aria-label={`Select ${file.name}`}
                                            onCheckedChange={(checked) => selection.toggle(file.id, checked)}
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
                                    <TableCell className="px-1.5 @sm:px-3">
                                        <FileActions
                                            file={file}
                                            pending={actions.pendingAction}
                                            onRename={() => setEditor({ kind: 'rename-file', file })}
                                            onAddToFolder={() => setEditor({ kind: 'file-folder', file })}
                                            onRemoveFromFolder={
                                                activeFolder
                                                    ? () => actions.removeFileFromFolder(activeFolder, file)
                                                    : undefined
                                            }
                                            onEditTags={() => setEditor({ kind: 'tags', file })}
                                            onChangeVisibility={() => actions.changeFileVisibility(file)}
                                            onCopy={(url) => void actions.copy(url)}
                                            onDelete={() =>
                                                requestRemoval({ kind: 'files', ids: [file.id], name: file.name })
                                            }
                                        />
                                    </TableCell>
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
            {editor?.kind === 'tags' && (
                <FileTagEditor file={editor.file} close={() => setEditor(undefined)} onChanged={refresh} />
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
                    error={actions.removalError}
                    pending={actions.removing}
                    close={actions.closeRemoval}
                    onConfirm={() => void actions.confirmRemoval()}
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
