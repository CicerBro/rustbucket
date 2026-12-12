import {
    CheckIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    DownloadIcon,
    ExternalLinkIcon,
    InfoIcon,
    LinkIcon,
    QrCodeIcon,
    Trash2Icon,
    XIcon,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';

import { DeleteItem } from '@/components/library/delete-item';
import { ImagePreview, type ImageSources } from '@/components/library/image-preview';
import type { PreviewFile, PreviewKind } from '@/components/library/items';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';

export type LightboxMedia = PreviewFile & {
    preview_kind: PreviewKind;
    sources?: ImageSources;
};

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const PdfPreview = lazy(() => import('./pdf-preview'));

export function MediaLightbox({
    file,
    onPrevious,
    onNext,
    onDeleted,
    finalFocus,
}: {
    file: LightboxMedia | undefined;
    onPrevious?: () => void;
    onNext?: () => void;
    onDeleted: () => void;
    finalFocus?: () => HTMLElement | true | null;
}) {
    const close = useRef<HTMLButtonElement>(null);

    return (
        <DialogContent
            showCloseButton={false}
            initialFocus={close}
            finalFocus={finalFocus}
            backdropClassName="bg-black/75 supports-backdrop-filter:backdrop-blur-none"
            className="flex h-auto max-h-[82dvh] w-fit max-w-[calc(100vw-2rem)] min-w-[min(18rem,calc(100vw-2rem))] flex-col gap-0 overflow-hidden bg-background p-0 sm:max-w-[min(84vw,74rem)]"
        >
            {file && (
                <LightboxContent
                    file={file}
                    closeRef={close}
                    onPrevious={onPrevious}
                    onNext={onNext}
                    onDeleted={onDeleted}
                />
            )}
        </DialogContent>
    );
}

function LightboxContent({
    file,
    closeRef,
    onPrevious,
    onNext,
    onDeleted,
}: {
    file: LightboxMedia;
    closeRef: RefObject<HTMLButtonElement | null>;
    onPrevious?: () => void;
    onNext?: () => void;
    onDeleted: () => void;
}) {
    const [panel, setPanel] = useState<'info' | 'qr' | 'link' | null>(null);
    const [copyResult, setCopyResult] = useState<{ id: number; copied: boolean }>();
    const [confirming, setConfirming] = useState(false);
    const detailsHref = `/dashboard/files/${file.id}`;
    const fileLink = file.url ?? new URL(detailsHref, window.location.origin).href;
    const previewHref = `/library/files/${file.id}/preview`;
    const newTabHref = file.sources ? (file.sources.original ?? file.sources.thumbnail ?? detailsHref) : previewHref;
    const mediaLabel = file.preview_kind === 'pdf' ? 'PDF' : file.preview_kind;
    const copied = copyResult?.id === file.id && copyResult.copied;

    useEffect(() => {
        if (!copyResult?.copied) return;
        const timer = window.setTimeout(() => setCopyResult(undefined), 2200);
        return () => window.clearTimeout(timer);
    }, [copyResult]);

    function togglePanel(next: 'info' | 'qr') {
        setPanel((current) => (current === next ? null : next));
    }

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(fileLink);
            setCopyResult({ id: file.id, copied: true });
            notifyCopied();
        } catch {
            setCopyResult({ id: file.id, copied: false });
            setPanel((current) => (current === 'qr' ? 'qr' : 'link'));
        }
    }

    function handleArrow(event: KeyboardEvent<HTMLDivElement>) {
        if (
            confirming ||
            event.target instanceof HTMLMediaElement ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey
        )
            return;
        const navigate = event.key === 'ArrowLeft' ? onPrevious : event.key === 'ArrowRight' ? onNext : undefined;
        if (!navigate) return;
        event.preventDefault();
        navigate();
    }

    return (
        <div className="flex min-h-0 flex-col" onKeyDown={handleArrow}>
            <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-2 py-2 sm:px-3">
                <div className="flex min-w-0 flex-1 basis-full items-center gap-2 px-2 sm:basis-0 sm:px-0">
                    <DialogTitle className="min-w-0 truncate" title={file.name}>
                        {file.name}
                    </DialogTitle>
                    <Badge variant="outline">{file.is_public ? 'Public' : 'Private'}</Badge>
                </div>
                <div role="group" aria-label="File actions" className="flex max-w-full flex-wrap gap-0.5 sm:gap-1">
                    <a
                        href={`/library/files/${file.id}/download`}
                        aria-label={`Download ${mediaLabel}`}
                        title="Download"
                        className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                    >
                        <DownloadIcon aria-hidden="true" />
                    </a>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="File information"
                        aria-pressed={panel === 'info'}
                        title="File information"
                        className="aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
                        onClick={() => togglePanel('info')}
                    >
                        <InfoIcon aria-hidden="true" />
                    </Button>
                    <a
                        href={newTabHref}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${mediaLabel} in new tab`}
                        title="Open in new tab"
                        className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                    >
                        <ExternalLinkIcon aria-hidden="true" />
                    </a>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Copy ${mediaLabel} link`}
                        title={copied ? 'Copied to clipboard' : 'Copy link'}
                        onClick={() => void copyLink()}
                    >
                        {copied ? <CheckIcon aria-hidden="true" /> : <LinkIcon aria-hidden="true" />}
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Show QR code"
                        aria-pressed={panel === 'qr'}
                        title="QR code"
                        className="aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
                        onClick={() => togglePanel('qr')}
                    >
                        <QrCodeIcon aria-hidden="true" />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${mediaLabel}`}
                        title="Delete"
                        className="hover:text-destructive"
                        onClick={() => setConfirming(true)}
                    >
                        <Trash2Icon aria-hidden="true" />
                    </Button>
                    <DialogClose
                        aria-label="Close preview"
                        title="Close"
                        render={<Button ref={closeRef} variant="ghost" size="icon" />}
                    >
                        <XIcon aria-hidden="true" />
                    </DialogClose>
                    <span role="status" className="sr-only">
                        {copied ? 'Copied to clipboard.' : ''}
                    </span>
                </div>
            </header>

            <div className="min-h-0 min-w-0 overflow-auto overscroll-contain">
                <div className="relative flex min-w-0 justify-center">
                    <MediaPreview key={file.id} file={file} src={previewHref} />
                    {(onPrevious || onNext) && (
                        <>
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                aria-label="Previous file"
                                title="Previous file"
                                disabled={!onPrevious}
                                focusableWhenDisabled
                                className="absolute start-2 top-1/2 -translate-y-1/2 bg-card sm:start-4"
                                onClick={onPrevious}
                            >
                                <ChevronLeftIcon aria-hidden="true" />
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                aria-label="Next file"
                                title="Next file"
                                disabled={!onNext}
                                focusableWhenDisabled
                                className="absolute end-2 top-1/2 -translate-y-1/2 bg-card sm:end-4"
                                onClick={onNext}
                            >
                                <ChevronRightIcon aria-hidden="true" />
                            </Button>
                        </>
                    )}
                </div>
                {panel && (
                    <aside className="flex min-w-0 flex-col gap-3 border-t bg-card px-4 py-3">
                        {panel === 'info' ? (
                            <>
                                <h2 className="font-heading font-medium">File information</h2>
                                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                                    <div>
                                        <dt className="text-muted-foreground">File type</dt>
                                        <dd className="wrap-anywhere">{file.mime_type}</dd>
                                    </div>
                                    <div>
                                        <dt className="text-muted-foreground">Size</dt>
                                        <dd>{formatBytes(file.size)}</dd>
                                    </div>
                                    <div>
                                        <dt className="text-muted-foreground">Uploaded</dt>
                                        <dd>
                                            <time dateTime={file.created_at}>
                                                {dates.format(new Date(file.created_at))}
                                            </time>
                                        </dd>
                                    </div>
                                </dl>
                            </>
                        ) : (
                            <>
                                <h2 className="font-heading font-medium">{panel === 'qr' ? 'QR code' : 'File link'}</h2>
                                {copyResult?.id === file.id && !copyResult.copied && (
                                    <Alert variant="destructive">
                                        <AlertDescription>
                                            Could not copy. You can select the link below.
                                        </AlertDescription>
                                    </Alert>
                                )}
                                {panel === 'qr' && (
                                    <QRCodeSVG
                                        value={fileLink}
                                        size={192}
                                        marginSize={4}
                                        title={`QR code for ${file.name}`}
                                        className="h-auto max-w-full rounded-lg"
                                    />
                                )}
                                <a
                                    href={fileLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-sm break-all text-primary underline-offset-3 hover:underline"
                                >
                                    {fileLink}
                                </a>
                                {!file.is_public && (
                                    <p className="text-xs text-muted-foreground">
                                        Only the file owner can open this link.
                                    </p>
                                )}
                            </>
                        )}
                    </aside>
                )}
            </div>

            {confirming && (
                <DeleteItem
                    collection="files"
                    id={file.id}
                    name={file.name}
                    close={() => setConfirming(false)}
                    onDeleted={onDeleted}
                />
            )}
        </div>
    );
}

function MediaPreview({ file, src }: { file: LightboxMedia; src: string }) {
    const player = useRef<HTMLMediaElement | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const element = player.current;
        return () => element?.pause();
    }, []);

    function registerPlayer(element: HTMLMediaElement | null) {
        player.current = element;
    }

    if (failed) {
        return (
            <div className="p-4">
                <Alert>
                    <AlertDescription>
                        This file could not be played in your browser. Use Download to open it in a media player.
                    </AlertDescription>
                </Alert>
            </div>
        );
    }

    if (file.preview_kind === 'video') {
        return (
            <video
                ref={registerPlayer}
                src={src}
                aria-label={file.name}
                controls
                playsInline
                preload="metadata"
                width={960}
                height={540}
                onError={() => setFailed(true)}
                className="block h-auto max-h-[62dvh] w-[min(74vw,56rem)] max-w-full bg-black object-contain"
            />
        );
    }

    if (file.preview_kind === 'audio') {
        return (
            <div className="w-[min(74vw,28rem)] max-w-full p-3">
                <audio
                    ref={registerPlayer}
                    src={src}
                    aria-label={file.name}
                    controls
                    preload="metadata"
                    onError={() => setFailed(true)}
                    className="block w-full"
                />
            </div>
        );
    }

    if (file.preview_kind === 'pdf') {
        return (
            <Suspense
                fallback={
                    <div role="status" className="flex min-h-32 items-center gap-2 px-4 text-muted-foreground">
                        <Spinner aria-hidden="true" /> Loading PDF…
                    </div>
                }
            >
                <PdfPreview src={src} name={file.name} />
            </Suspense>
        );
    }

    return (
        <ImagePreview
            sources={file.sources ?? { original: src, thumbnail: `/library/files/${file.id}/thumbnail` }}
            alt={file.name}
            className="block max-h-[67dvh] max-w-full object-contain"
            priority
        />
    );
}
