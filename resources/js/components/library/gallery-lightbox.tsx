import {
    CheckIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    CircleAlertIcon,
    DownloadIcon,
    ExternalLinkIcon,
    InfoIcon,
    LinkIcon,
    QrCodeIcon,
    Trash2Icon,
    XIcon,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from 'react';

import { DeleteItem } from '@/components/library/delete-item';
import { FileTypeIcon } from '@/components/library/file-type-icon';
import { isHeif } from '@/components/library/image-sources';
import { MediaPreview, type LightboxMedia } from '@/components/library/media-preview';
import { VisibilityBadge } from '@/components/library/visibility-badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';

export type { LightboxMedia } from '@/components/library/media-preview';

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function MediaLightbox({
    file,
    onPrevious,
    onNext,
    onDeleted,
    finalFocus,
    onFirstVideoFrame,
}: {
    file: LightboxMedia | undefined;
    onPrevious?: () => void;
    onNext?: () => void;
    onDeleted: () => void;
    finalFocus?: () => HTMLElement | true | null;
    onFirstVideoFrame?: (video: HTMLVideoElement) => void;
}) {
    const close = useRef<HTMLButtonElement>(null);

    return (
        <DialogContent
            showCloseButton={false}
            initialFocus={close}
            finalFocus={finalFocus}
            className="flex max-h-[88dvh] w-fit max-w-[calc(100vw-2rem)] min-w-[min(20rem,100vw-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(90vw,74rem)]"
        >
            {file && (
                <LightboxContent
                    file={file}
                    closeRef={close}
                    onPrevious={onPrevious}
                    onNext={onNext}
                    onDeleted={onDeleted}
                    onFirstVideoFrame={onFirstVideoFrame}
                />
            )}
        </DialogContent>
    );
}

function ActionTooltip({ label, children }: { label: string; children: ReactElement }) {
    return (
        <Tooltip>
            <TooltipTrigger render={children} />
            <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
    );
}

function LightboxContent({
    file,
    closeRef,
    onPrevious,
    onNext,
    onDeleted,
    onFirstVideoFrame,
}: {
    file: LightboxMedia;
    closeRef: RefObject<HTMLButtonElement | null>;
    onPrevious?: () => void;
    onNext?: () => void;
    onDeleted: () => void;
    onFirstVideoFrame?: (video: HTMLVideoElement) => void;
}) {
    const [panel, setPanel] = useState<'info' | 'qr' | 'link' | null>(null);
    const [copyResult, setCopyResult] = useState<{ id: number; copied: boolean }>();
    const [confirming, setConfirming] = useState(false);
    const detailsHref = `/dashboard/files/${file.id}`;
    const fileLink = file.url ?? new URL(detailsHref, window.location.origin).href;
    const previewHref = `/library/files/${file.id}/preview`;
    const imageHref = isHeif(file.mime_type)
        ? detailsHref
        : (file.sources?.original ?? file.sources?.thumbnail ?? previewHref);
    const newTabHref = file.preview_kind === 'image' ? imageHref : previewHref;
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
            event.defaultPrevented ||
            (event.target instanceof Element && event.target.closest('audio, video, [data-slot="video-preview"]')) ||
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
            <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card p-2.5 sm:px-4">
                <div className="flex min-w-0 flex-1 basis-full items-center gap-2 sm:basis-0">
                    <FileTypeIcon name={file.name} mimeType={file.mime_type} />
                    <DialogTitle className="min-w-0 truncate" title={file.name}>
                        {file.name}
                    </DialogTitle>
                    <DialogDescription className="sr-only">Preview of {file.name}</DialogDescription>
                    <VisibilityBadge isPublic={file.is_public} />
                </div>
                <div role="group" aria-label="File actions" className="flex max-w-full flex-wrap gap-0.5 sm:gap-1">
                    <ActionTooltip label="Download">
                        <a
                            href={`/library/files/${file.id}/download`}
                            aria-label={`Download ${mediaLabel}`}
                            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                        >
                            <DownloadIcon aria-hidden="true" />
                        </a>
                    </ActionTooltip>
                    <ActionTooltip label="File information">
                        <Button
                            variant={panel === 'info' ? 'default' : 'ghost'}
                            size="icon"
                            aria-label="File information"
                            aria-pressed={panel === 'info'}
                            onClick={() => togglePanel('info')}
                        >
                            <InfoIcon aria-hidden="true" />
                        </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Open in new tab">
                        <a
                            href={newTabHref}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Open ${mediaLabel} in new tab`}
                            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                        >
                            <ExternalLinkIcon aria-hidden="true" />
                        </a>
                    </ActionTooltip>
                    <ActionTooltip label={copied ? 'Copied to clipboard' : 'Copy link'}>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Copy ${mediaLabel} link`}
                            onClick={() => void copyLink()}
                        >
                            {copied ? <CheckIcon aria-hidden="true" /> : <LinkIcon aria-hidden="true" />}
                        </Button>
                    </ActionTooltip>
                    <ActionTooltip label="QR code">
                        <Button
                            variant={panel === 'qr' ? 'default' : 'ghost'}
                            size="icon"
                            aria-label="Show QR code"
                            aria-pressed={panel === 'qr'}
                            onClick={() => togglePanel('qr')}
                        >
                            <QrCodeIcon aria-hidden="true" />
                        </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Delete">
                        <Button
                            variant="destructive"
                            size="icon"
                            aria-label={`Delete ${mediaLabel}`}
                            onClick={() => setConfirming(true)}
                        >
                            <Trash2Icon aria-hidden="true" />
                        </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Close">
                        <DialogClose
                            aria-label="Close preview"
                            render={<Button ref={closeRef} variant="ghost" size="icon" />}
                        >
                            <XIcon aria-hidden="true" />
                        </DialogClose>
                    </ActionTooltip>
                    <span role="status" className="sr-only">
                        {copied ? 'Copied to clipboard.' : ''}
                    </span>
                </div>
            </header>

            <div className="min-h-0 min-w-0 overflow-auto overscroll-contain">
                <div className="relative flex min-w-0 justify-center bg-muted/40">
                    <MediaPreview key={file.id} file={file} src={previewHref} onFirstVideoFrame={onFirstVideoFrame} />
                    {(onPrevious || onNext) && (
                        <>
                            <Button
                                type="button"
                                variant="secondary"
                                size="icon"
                                aria-label="Previous file"
                                title="Previous file"
                                disabled={!onPrevious}
                                focusableWhenDisabled
                                className="absolute start-2 top-1/2 -translate-y-1/2 sm:start-4"
                                onClick={onPrevious}
                            >
                                <ChevronLeftIcon aria-hidden="true" />
                            </Button>
                            <Button
                                type="button"
                                variant="secondary"
                                size="icon"
                                aria-label="Next file"
                                title="Next file"
                                disabled={!onNext}
                                focusableWhenDisabled
                                className="absolute end-2 top-1/2 -translate-y-1/2 sm:end-4"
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
                                    <Alert variant="destructive" role="alert">
                                        <CircleAlertIcon />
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
                                    className="text-sm break-all text-primary-text underline-offset-3 hover:underline"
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
