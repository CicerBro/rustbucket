import { usePage } from '@inertiajs/react';
import { ArrowUpRight, Check, CloudUpload, Copy, FilePlus2, FolderOpen, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { ButtonLink } from '@/components/button-link';
import { FileTypeIcon } from '@/components/library/file-type-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { uploadFile, type StoredFile, type UploadTransfer } from '@/components/upload-transport';
import { ApiError } from '@/lib/api';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { captureVideoThumbnail, storeVideoThumbnail } from '@/lib/video-thumbnail';

const visibilityOptions = [
    { value: 'private', label: 'Private' },
    { value: 'public', label: 'Public' },
] as const;

type UploadState =
    | { status: 'queued' }
    | { status: 'uploading' | 'waiting'; progress?: number }
    | { status: 'paused' }
    | { status: 'complete'; file: StoredFile | null }
    | { status: 'failed'; message: string; retryable?: false };

interface Upload extends UploadTransfer {
    id: number;
    state: UploadState;
}

function fileSelectionKey(file: File) {
    return JSON.stringify([file.name, file.size, file.lastModified, file.type, file.webkitRelativePath]);
}

async function saveVideoThumbnail(file: StoredFile, source: File) {
    try {
        const thumbnail = await captureVideoThumbnail(source);
        if (!thumbnail) return;

        await storeVideoThumbnail(`/library/files/${file.id}/thumbnail`, thumbnail);
    } catch {
        // The video upload is already complete and can be used without its thumbnail.
    }
}

function uploadErrorMessage(error: unknown) {
    if (!(error instanceof ApiError)) return 'Upload failed. Check your connection and try again.';
    if (error.status === 429 && error.retryAfterSeconds !== undefined) {
        return 'Too many upload requests. Wait before retrying.';
    }
    return Object.values(error.fields).flat()[0] ?? error.message;
}

export function UploadBox({
    maxFileBytes,
    remainingBytes,
    acceptingFiles = true,
    onUploaded,
    onFinished,
    onWorkingChange,
    destination,
    pageDrop,
    showFilesLink = !destination,
    guest = false,
    requestUrl,
}: {
    maxFileBytes: number;
    remainingBytes?: number | null;
    acceptingFiles?: boolean;
    onUploaded?: () => void;
    onFinished?: () => void;
    onWorkingChange?: (working: boolean) => void;
    destination?: { id: number | null; label: string };
    pageDrop?: { files?: readonly File[]; dragging: boolean };
    showFilesLink?: boolean;
    guest?: boolean;
    requestUrl?: string;
}) {
    const { thumbnails_enabled: thumbnailsEnabled } = usePage<{ thumbnails_enabled: boolean }>().props;
    const dropTitleId = useId();
    const visibilityId = useId();
    const input = useRef<HTMLInputElement>(null);
    const queue = useRef(Promise.resolve());
    const mounted = useRef(false);
    const running = useRef<{ id: number; controller: AbortController }>(null);
    const nextId = useRef(0);
    const batch = useRef({ ids: new Set<number>(), selection: new Map<string, number>(), uploaded: false });
    const dragDepth = useRef(0);
    const [dragging, setDragging] = useState(false);
    const lastDrop = useRef<readonly File[]>(undefined);
    const hasPageDrop = pageDrop !== undefined;
    const isDragging = pageDrop?.dragging ?? dragging;
    const droppedFiles = pageDrop?.files;
    const [isPublic, setIsPublic] = useState(false);
    const guestUpload = guest || Boolean(requestUrl);
    const keepSelection = destination !== undefined;
    const folderId = destination?.id ?? null;
    const [uploads, setUploads] = useState<Upload[]>([]);
    const [clipboardStatus, setClipboardStatus] = useState('');
    const [skippedDuplicates, setSkippedDuplicates] = useState(0);

    const run = useCallback(
        (upload: Upload) => {
            const active = batch.current;
            const selectionKey = fileSelectionKey(upload.source);
            const selectedId = active.selection.get(selectionKey);
            if (active.ids.has(upload.id) || (selectedId !== undefined && selectedId !== upload.id)) return;
            active.ids.add(upload.id);
            active.selection.set(selectionKey, upload.id);
            if (active.ids.size === 1) onWorkingChange?.(true);

            function setStatus(state: UploadState) {
                setUploads((items) => items.map((item) => (item.id === upload.id ? { ...upload, state } : item)));
            }

            setStatus({ status: 'queued' });
            queue.current = queue.current.then(async () => {
                const controller = new AbortController();
                const { signal } = controller;
                try {
                    if (!mounted.current) return;
                    running.current = { id: upload.id, controller };
                    let progress = requestUrl ? 0 : undefined;
                    setStatus({ status: 'uploading', progress });
                    const file = await uploadFile(upload, {
                        guest,
                        requestUrl,
                        signal,
                        onProgress: (value) => {
                            progress = value;
                            if (!signal.aborted) setStatus({ status: 'uploading', progress });
                        },
                        onWaiting: (seconds) => {
                            if (!signal.aborted)
                                setStatus({ status: seconds === null ? 'uploading' : 'waiting', progress });
                        },
                    });
                    signal.throwIfAborted();
                    if (thumbnailsEnabled && file?.preview_kind === 'video') {
                        await saveVideoThumbnail(file, upload.source);
                    }
                    signal.throwIfAborted();
                    setStatus({ status: 'complete', file });
                    active.uploaded = true;
                    onUploaded?.();
                } catch (error) {
                    if (!mounted.current) return;
                    if (signal.aborted) {
                        setStatus({ status: 'paused' });
                        return;
                    }
                    setStatus({
                        status: 'failed',
                        message: uploadErrorMessage(error),
                        retryable:
                            error instanceof ApiError &&
                            (error.fields.folder_id || (requestUrl && [403, 404, 410].includes(error.status)))
                                ? false
                                : undefined,
                    });
                } finally {
                    running.current = null;
                    active.ids.delete(upload.id);
                    if (active.ids.size === 0) {
                        const uploaded = active.uploaded;
                        if (!keepSelection) active.selection.clear();
                        active.uploaded = false;
                        if (mounted.current) {
                            onWorkingChange?.(false);
                            if (uploaded) onFinished?.();
                        }
                    }
                }
            });
        },
        [guest, keepSelection, onFinished, onUploaded, onWorkingChange, requestUrl, thumbnailsEnabled],
    );

    const enqueue = useCallback(
        (files: FileList | readonly File[]) => {
            if (!acceptingFiles) return;
            const selection = new Set(batch.current.selection.keys());
            const unique = Array.from(files).filter((file) => {
                const key = fileSelectionKey(file);
                if (selection.has(key)) return false;
                selection.add(key);
                return true;
            });
            setSkippedDuplicates(files.length - unique.length);
            if (!unique.length) return;

            const additions = unique.map((source): Upload => ({
                id: nextId.current++,
                source,
                isPublic,
                folderId,
                state:
                    requestUrl && source.size === 0
                        ? { status: 'failed', message: 'Choose a file that has content.', retryable: false }
                        : source.size > maxFileBytes
                          ? { status: 'failed', message: `The limit is ${formatBytes(maxFileBytes)} per file.` }
                          : remainingBytes != null && source.size > remainingBytes
                            ? {
                                  status: 'failed',
                                  message: `This link has ${formatBytes(remainingBytes)} remaining across all files.`,
                                  retryable: false,
                              }
                            : { status: 'queued' },
            }));
            setUploads((items) => [...items, ...additions]);
            additions.filter((upload) => upload.state.status === 'queued').forEach(run);
        },
        [acceptingFiles, folderId, isPublic, maxFileBytes, remainingBytes, requestUrl, run],
    );

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            running.current?.controller.abort();
        };
    }, []);

    useEffect(() => {
        if (!droppedFiles || lastDrop.current === droppedFiles) return;

        lastDrop.current = droppedFiles;
        enqueue(droppedFiles);
    }, [droppedFiles, enqueue]);

    useEffect(() => {
        function paste(event: ClipboardEvent) {
            const files = event.clipboardData?.files;
            if (
                !acceptingFiles ||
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
        if (!hasPageDrop) {
            window.addEventListener('dragover', preventFileNavigation);
            window.addEventListener('drop', preventFileNavigation);
        }
        return () => {
            window.removeEventListener('paste', paste);
            window.removeEventListener('dragover', preventFileNavigation);
            window.removeEventListener('drop', preventFileNavigation);
        };
    }, [acceptingFiles, enqueue, hasPageDrop]);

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
        <div className="flex min-w-0 flex-col gap-4">
            {acceptingFiles && !guestUpload && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    {destination && (
                        <div className="flex min-w-0 items-center gap-2.5">
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
                                <FolderOpen className="size-4 text-muted-foreground" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                                <p className="text-xs text-muted-foreground">Destination</p>
                                <p className="truncate text-sm font-medium" title={destination.label}>
                                    {destination.label}
                                </p>
                            </div>
                        </div>
                    )}
                    <Field orientation="horizontal" className="w-auto">
                        <FieldLabel htmlFor={visibilityId}>Visibility</FieldLabel>
                        <Select
                            items={visibilityOptions}
                            value={isPublic ? 'public' : 'private'}
                            onValueChange={(value) => setIsPublic(value === 'public')}
                        >
                            <SelectTrigger id={visibilityId}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent align="end">
                                {visibilityOptions.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>
                                        {option.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                </div>
            )}
            {acceptingFiles && (
                <section
                    aria-labelledby={dropTitleId}
                    className={cn(
                        'flex flex-col items-center justify-center rounded-2xl border border-dashed bg-card px-6 text-center transition-colors',
                        destination ? 'min-h-44 gap-3 py-6' : 'min-h-60 gap-4 py-10',
                        isDragging && 'border-primary bg-primary/8',
                    )}
                    onDragEnter={(event) => {
                        if (!hasPageDrop && event.dataTransfer.types.includes('Files')) {
                            dragDepth.current += 1;
                            setDragging(true);
                        }
                    }}
                    onDragOver={(event) => {
                        if (!hasPageDrop && event.dataTransfer.types.includes('Files')) {
                            event.preventDefault();
                            event.dataTransfer.dropEffect = 'copy';
                        }
                    }}
                    onDragLeave={() => {
                        if (hasPageDrop) return;
                        dragDepth.current = Math.max(0, dragDepth.current - 1);
                        if (dragDepth.current === 0) setDragging(false);
                    }}
                    onDrop={(event) => {
                        if (hasPageDrop) return;
                        event.preventDefault();
                        dragDepth.current = 0;
                        setDragging(false);
                        if (event.dataTransfer.files.length) enqueue(event.dataTransfer.files);
                    }}
                >
                    <div className="grid size-12 place-items-center rounded-xl border border-primary/15 bg-primary/8 text-foreground">
                        <CloudUpload className="size-5.5" aria-hidden="true" />
                    </div>
                    <div className="flex flex-col gap-1">
                        <h2
                            id={dropTitleId}
                            className={cn('font-semibold tracking-tight', destination ? 'text-base' : 'text-xl')}
                        >
                            {isDragging ? 'Release to upload' : 'Drop files here'}
                        </h2>
                        <p className="text-sm text-muted-foreground">
                            You can also paste files. Up to {formatBytes(maxFileBytes)} per file.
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
                    <Button type="button" onClick={() => input.current?.click()} size={destination ? 'default' : 'lg'}>
                        <FilePlus2 data-icon="inline-start" />
                        Choose files
                    </Button>
                </section>
            )}
            {acceptingFiles && guestUpload && (
                <p className="text-sm text-muted-foreground">
                    {requestUrl
                        ? 'Files go to the recipient for review.'
                        : 'Files are sent to an administrator for review.'}
                </p>
            )}
            {skippedDuplicates > 0 && (
                <p className="text-sm text-muted-foreground" role="status">
                    {skippedDuplicates === 1
                        ? 'Skipped 1 duplicate file.'
                        : `Skipped ${skippedDuplicates} duplicate files.`}
                </p>
            )}
            {uploads.length > 0 && (
                <ul
                    aria-label={requestUrl ? 'Upload status' : 'Recent uploads'}
                    className="divide-y rounded-xl border bg-card"
                >
                    {uploads.map((upload) => (
                        <li key={upload.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                            <FileTypeIcon name={upload.source.name} mimeType={upload.source.type} />
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium wrap-anywhere">{upload.source.name}</p>
                                <div className="text-xs text-muted-foreground" role="status">
                                    {upload.state.status === 'complete' &&
                                        (requestUrl ? (
                                            <Badge>
                                                <Check data-icon="inline-start" /> Received
                                            </Badge>
                                        ) : (
                                            <span>
                                                {formatBytes(upload.source.size)} ·{' '}
                                                {guest
                                                    ? 'Pending review'
                                                    : upload.state.file?.url
                                                      ? 'Public'
                                                      : 'Private'}
                                            </span>
                                        ))}
                                    {upload.state.status === 'queued' && `${formatBytes(upload.source.size)} · Queued`}
                                    {upload.state.status === 'uploading' &&
                                        (upload.state.progress === 99 ? 'Saving file' : 'Uploading')}
                                    {upload.state.status === 'waiting' && 'Waiting for the upload rate limit'}
                                    {upload.state.status === 'paused' && 'Upload paused'}
                                    {upload.state.status === 'failed' && (
                                        <span className="text-destructive">{upload.state.message}</span>
                                    )}
                                </div>
                                {(upload.state.status === 'uploading' || upload.state.status === 'waiting') &&
                                    upload.state.progress !== undefined && (
                                        <Progress
                                            className="mt-1"
                                            value={upload.state.progress}
                                            aria-label={`Upload progress for ${upload.source.name}`}
                                        />
                                    )}
                            </div>
                            {upload.state.status === 'uploading' && upload.state.progress === undefined && (
                                <Spinner aria-hidden="true" />
                            )}
                            {upload.state.status === 'waiting' && (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    type="button"
                                    onClick={() => {
                                        if (running.current?.id === upload.id) running.current.controller.abort();
                                    }}
                                >
                                    Pause
                                </Button>
                            )}
                            {acceptingFiles &&
                                upload.source.size <= maxFileBytes &&
                                (upload.state.status === 'paused' ||
                                    (upload.state.status === 'failed' && upload.state.retryable !== false)) && (
                                    <Button size="sm" variant="outline" type="button" onClick={() => run(upload)}>
                                        <RotateCcw data-icon="inline-start" />{' '}
                                        {upload.state.status === 'paused' ? 'Resume' : 'Retry'}
                                    </Button>
                                )}
                            {!requestUrl &&
                                upload.state.status === 'complete' &&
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
                                            render={<a href={upload.state.file.url} aria-label="Open public link" />}
                                        >
                                            <ArrowUpRight />
                                        </Button>
                                    </div>
                                ) : (
                                    <Check className="size-4 text-primary-text" aria-label="Upload complete" />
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
