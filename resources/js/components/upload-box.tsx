import { ArrowUpRight, Check, CloudUpload, Copy, File, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ButtonLink } from '@/components/button-link';
import { FolderSelect, useFolders } from '@/components/library/folder-select';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';
import { cn } from '@/lib/utils';

const multipartLimit = 63 * 1024 * 1024;

interface StoredFile {
    id: number;
    url: string | null;
}

interface UploadSession {
    id: string;
    chunk_size: number;
    chunk_count: number;
    received_chunks: number[];
}

type UploadState =
    | { status: 'queued' }
    | { status: 'uploading'; progress?: number }
    | { status: 'complete'; file: StoredFile | null }
    | { status: 'failed'; message: string; retryable?: false };

interface Upload {
    id: number;
    source: File;
    share: boolean;
    folderId: number | null;
    session?: string;
    state: UploadState;
}

function formWithFile(file: Blob, name: string) {
    const form = new FormData();
    form.set('file', file, name);
    return form;
}

async function uploadFile(
    upload: Upload,
    guest: boolean,
    progress: (value: number) => void,
): Promise<StoredFile | null> {
    const { source, share, folderId } = upload;

    if (guest) {
        await requestJson('/uploads/guest', {
            method: 'POST',
            body: formWithFile(source, source.name),
        });
        return null;
    }

    if (source.size <= multipartLimit) {
        const form = formWithFile(source, source.name);
        form.set('is_public', share ? '1' : '0');
        if (folderId !== null) form.set('folder_id', String(folderId));
        return requestJson<StoredFile>('/library/files', { method: 'POST', body: form });
    }

    async function startSession() {
        const session = await requestJson<UploadSession>('/library/uploads', {
            method: 'POST',
            body: { name: source.name, size: source.size, is_public: share, folder_id: folderId },
        });
        upload.session = session.id;
        return session;
    }

    let session: UploadSession;
    if (upload.session) {
        try {
            session = await requestJson<UploadSession>(`/library/uploads/${upload.session}`);
        } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 404) throw error;
            session = await startSession();
        }
    } else {
        session = await startSession();
    }

    const received = new Set(session.received_chunks);
    for (let index = 0; index < session.chunk_count; index += 1) {
        const end = Math.min((index + 1) * session.chunk_size, source.size);
        if (!received.has(index)) {
            const chunk = source.slice(index * session.chunk_size, end);
            await requestJson(`/library/uploads/${session.id}/chunks/${index}`, {
                method: 'PUT',
                body: formWithFile(chunk, source.name),
            });
        }
        progress(Math.min(99, Math.floor((end / source.size) * 100)));
    }

    return requestJson<StoredFile>(`/library/uploads/${session.id}/completion`, { method: 'POST' });
}

export function UploadBox({
    maxFileBytes,
    onUploaded,
    showFilesLink = true,
    guest = false,
    allowFolderSelection = false,
    initialFolderId,
}: {
    maxFileBytes: number;
    onUploaded?: () => void;
    showFilesLink?: boolean;
    guest?: boolean;
    allowFolderSelection?: boolean;
    initialFolderId?: number;
}) {
    const input = useRef<HTMLInputElement>(null);
    const queue = useRef(Promise.resolve());
    const nextId = useRef(0);
    const busy = useRef(new Set<number>());
    const dragDepth = useRef(0);
    const [dragging, setDragging] = useState(false);
    const [share, setShare] = useState(false);
    const selectFolder = allowFolderSelection && !guest;
    const folders = useFolders(selectFolder);
    const [chosenFolder, setChosenFolder] = useState<number | null>();
    const folderId = chosenFolder === undefined ? (initialFolderId ?? null) : chosenFolder;
    const unavailableFolder =
        folderId !== null && folders !== undefined && !folders.folders.some((folder) => folder.id === folderId);
    const folderBlocked = selectFolder && (unavailableFolder || (folderId !== null && folders === undefined));
    const [uploads, setUploads] = useState<Upload[]>([]);
    const [clipboardStatus, setClipboardStatus] = useState('');

    const run = useCallback(
        (upload: Upload) => {
            if (busy.current.has(upload.id)) return;
            busy.current.add(upload.id);

            function setStatus(state: UploadState) {
                setUploads((items) => items.map((item) => (item.id === upload.id ? { ...upload, state } : item)));
            }

            setStatus({ status: 'queued' });
            queue.current = queue.current.then(async () => {
                setStatus({ status: 'uploading' });
                try {
                    const file = await uploadFile(upload, guest, (progress) =>
                        setStatus({ status: 'uploading', progress }),
                    );
                    setStatus({ status: 'complete', file });
                    onUploaded?.();
                } catch (error) {
                    const message =
                        error instanceof ApiError
                            ? (Object.values(error.fields).flat()[0] ?? error.message)
                            : 'Upload failed. Check your connection and try again.';
                    setStatus({
                        status: 'failed',
                        message,
                        retryable: error instanceof ApiError && error.fields.folder_id ? false : undefined,
                    });
                } finally {
                    busy.current.delete(upload.id);
                }
            });
        },
        [guest, onUploaded],
    );

    const enqueue = useCallback(
        (files: FileList | readonly File[]) => {
            if (folderBlocked) return;
            const additions = Array.from(files, (source): Upload => ({
                id: nextId.current++,
                source,
                share,
                folderId: selectFolder ? folderId : null,
                state:
                    source.size > maxFileBytes
                        ? { status: 'failed', message: `The limit is ${formatBytes(maxFileBytes)} per file.` }
                        : { status: 'queued' },
            }));
            setUploads((items) => [...items, ...additions]);
            additions.filter((upload) => upload.state.status === 'queued').forEach(run);
        },
        [folderBlocked, folderId, maxFileBytes, run, selectFolder, share],
    );

    useEffect(() => {
        function paste(event: ClipboardEvent) {
            const files = event.clipboardData?.files;
            if (
                !files?.length ||
                (event.target instanceof HTMLElement &&
                    (event.target.isContentEditable || event.target.closest('input:not([type="file"]), textarea')))
            ) {
                return;
            }

            event.preventDefault();
            enqueue(files);
        }

        function preventFileNavigation(event: DragEvent) {
            if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
        }

        window.addEventListener('paste', paste);
        window.addEventListener('dragover', preventFileNavigation);
        window.addEventListener('drop', preventFileNavigation);
        return () => {
            window.removeEventListener('paste', paste);
            window.removeEventListener('dragover', preventFileNavigation);
            window.removeEventListener('drop', preventFileNavigation);
        };
    }, [enqueue]);

    async function copyLink(url: string) {
        try {
            await navigator.clipboard.writeText(url);
            setClipboardStatus('');
            notifyCopied();
        } catch {
            setClipboardStatus('Could not copy the link. Open the link to copy it from the address bar.');
        }
    }

    return (
        <div className="flex flex-col gap-4">
            {selectFolder && (
                <div className="w-full max-w-sm">
                    <FolderSelect
                        label="Upload to folder"
                        result={folders}
                        value={folderId}
                        onChange={setChosenFolder}
                        allowNoFolder
                        unavailable={unavailableFolder}
                    />
                </div>
            )}
            <section
                aria-labelledby="drop-title"
                className={cn(
                    'flex min-h-60 flex-col items-center justify-center gap-4 rounded-2xl border border-dashed bg-card px-6 py-10 text-center transition-colors',
                    dragging && 'border-primary bg-secondary',
                )}
                onDragEnter={(event) => {
                    if (event.dataTransfer.types.includes('Files')) {
                        dragDepth.current += 1;
                        setDragging(true);
                    }
                }}
                onDragOver={(event) => {
                    if (event.dataTransfer.types.includes('Files')) {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'copy';
                    }
                }}
                onDragLeave={() => {
                    dragDepth.current = Math.max(0, dragDepth.current - 1);
                    if (dragDepth.current === 0) setDragging(false);
                }}
                onDrop={(event) => {
                    event.preventDefault();
                    dragDepth.current = 0;
                    setDragging(false);
                    if (event.dataTransfer.files.length) enqueue(event.dataTransfer.files);
                }}
            >
                <div className="grid size-12 place-items-center rounded-xl bg-secondary text-secondary-foreground">
                    <CloudUpload className="size-5.5" aria-hidden="true" />
                </div>
                <div className="flex flex-col gap-1">
                    <h2 id="drop-title" className="text-xl font-semibold tracking-tight">
                        Drop files here
                    </h2>
                    <p className="text-sm text-muted-foreground">
                        Paste a file anywhere on this page or choose one below.
                    </p>
                </div>
                <input
                    ref={input}
                    type="file"
                    multiple
                    hidden
                    onChange={(event) => {
                        if (event.currentTarget.files) enqueue(event.currentTarget.files);
                        event.currentTarget.value = '';
                    }}
                />
                <Button type="button" disabled={folderBlocked} onClick={() => input.current?.click()} size="lg">
                    Choose files
                </Button>
            </section>
            <div className="flex flex-wrap items-center justify-between gap-3">
                {guest ? (
                    <p className="text-sm text-muted-foreground">Files are sent to an administrator for review.</p>
                ) : (
                    <Field orientation="horizontal" className="w-auto">
                        <Checkbox id="share-new-uploads" checked={share} onCheckedChange={setShare} />
                        <FieldLabel htmlFor="share-new-uploads">Create a public share link</FieldLabel>
                    </Field>
                )}
                <p className="text-xs text-muted-foreground">Up to {formatBytes(maxFileBytes)} per file</p>
            </div>
            {uploads.length > 0 && (
                <ul aria-label="Recent uploads" className="divide-y rounded-xl border bg-card">
                    {uploads.map((upload) => (
                        <li key={upload.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                            <File className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">{upload.source.name}</p>
                                <div className="text-xs text-muted-foreground" role="status">
                                    {upload.state.status === 'complete' && (
                                        <span>
                                            {formatBytes(upload.source.size)} ·{' '}
                                            {guest
                                                ? 'Pending review'
                                                : upload.state.file?.url
                                                  ? 'Public link ready'
                                                  : 'Private'}
                                        </span>
                                    )}
                                    {upload.state.status === 'queued' && 'Queued'}
                                    {upload.state.status === 'uploading' && 'Uploading'}
                                    {upload.state.status === 'failed' && (
                                        <span className="text-destructive">{upload.state.message}</span>
                                    )}
                                </div>
                                {upload.state.status === 'uploading' && upload.state.progress !== undefined && (
                                    <progress
                                        className="mt-1 h-2 w-full accent-primary"
                                        value={upload.state.progress}
                                        max={100}
                                        aria-label={`Upload progress for ${upload.source.name}`}
                                    />
                                )}
                            </div>
                            {upload.state.status === 'uploading' && upload.state.progress === undefined && (
                                <Spinner aria-hidden="true" />
                            )}
                            {upload.state.status === 'failed' &&
                                upload.state.retryable !== false &&
                                upload.source.size <= maxFileBytes && (
                                    <Button size="sm" variant="outline" type="button" onClick={() => run(upload)}>
                                        <RotateCcw data-icon="inline-start" /> Retry
                                    </Button>
                                )}
                            {upload.state.status === 'complete' &&
                                (upload.state.file?.url ? (
                                    <div className="flex items-center gap-1">
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            type="button"
                                            onClick={() =>
                                                void copyLink(
                                                    upload.state.status === 'complete'
                                                        ? (upload.state.file?.url ?? '')
                                                        : '',
                                                )
                                            }
                                        >
                                            <Copy data-icon="inline-start" /> Copy link
                                        </Button>
                                        <Button
                                            size="icon-sm"
                                            variant="ghost"
                                            nativeButton={false}
                                            render={<a href={upload.state.file.url} aria-label="Open share link" />}
                                        >
                                            <ArrowUpRight />
                                        </Button>
                                    </div>
                                ) : (
                                    <Check className="size-4 text-primary" aria-label="Upload complete" />
                                ))}
                        </li>
                    ))}
                </ul>
            )}
            {clipboardStatus && (
                <p className="text-sm text-muted-foreground" role="status">
                    {clipboardStatus}
                </p>
            )}
            {showFilesLink && uploads.length > 0 && (
                <ButtonLink variant="link" href="/dashboard/files" className="self-start px-0">
                    Open files <ArrowUpRight data-icon="inline-end" />
                </ButtonLink>
            )}
        </div>
    );
}
