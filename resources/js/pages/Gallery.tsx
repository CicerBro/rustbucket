import { Head, router, usePage } from '@inertiajs/react';
import { ChevronLeftIcon, ChevronRightIcon, ImageIcon, LayoutGridIcon, ListIcon } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';

import { ButtonLink } from '@/components/button-link';
import { FileTypeIcon } from '@/components/library/file-type-icon';
import { FileUploadDialog } from '@/components/library/file-upload-dialog';
import { MediaLightbox, type LightboxMedia } from '@/components/library/gallery-lightbox';
import { ImagePreview, isHeif, type ImageSources } from '@/components/library/image-preview';
import { ManagerBrowser } from '@/components/library/manager-browser';
import { VisibilityBadge } from '@/components/library/visibility-badge';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/format-bytes';
import { encodeVideoThumbnail, snapshotVideoFrame, storeVideoThumbnail } from '@/lib/video-thumbnail';

type GalleryItem = Omit<LightboxMedia, 'preview_kind' | 'sources'> & {
    preview_kind: 'image' | 'video' | null;
    sources: ImageSources;
};

type GalleryPage = {
    data: GalleryItem[];
    current_page: number;
    last_page: number;
    next_page_url: string | null;
    prev_page_url: string | null;
    total: number;
};

export default function Gallery({ media, max_file_bytes }: { media: GalleryPage; max_file_bytes: number }) {
    const { thumbnails_enabled: thumbnailsEnabled } = usePage<{ thumbnails_enabled: boolean }>().props;
    const galleryTitle = useRef<HTMLHeadingElement>(null);
    const itemWasDeleted = useRef(false);
    const checkingThumbnails = useRef(new Set<number>());
    const [availableThumbnails, setAvailableThumbnails] = useState<Set<number>>(() => new Set());
    const [selection, setSelection] = useState<{ itemId: number; triggerId: string } | null>(null);
    const [view, setView] = useState<'grid' | 'list'>('grid');
    const previews = media.data.filter(canPreview);
    const index = previews.findIndex((item) => item.id === selection?.itemId);
    const selected = index >= 0 ? previews[index] : undefined;
    const canCaptureThumbnail =
        thumbnailsEnabled && selected?.preview_kind === 'video' && !availableThumbnails.has(selected.id);

    async function saveMissingThumbnail(item: GalleryItem, video: HTMLVideoElement) {
        const url = item.sources.thumbnail;
        if (!url || checkingThumbnails.current.has(item.id)) return;
        checkingThumbnails.current.add(item.id);

        try {
            // Capture before the request so playback cannot advance past the first frame.
            const frame = snapshotVideoFrame(video);
            if (!frame) return;

            const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000), redirect: 'error' });
            if (response.status === 404) {
                const thumbnail = await encodeVideoThumbnail(frame);
                if (!thumbnail) return;
                await storeVideoThumbnail(url, thumbnail);
            } else if (!response.ok) {
                return;
            }
            setAvailableThumbnails((previous) => new Set(previous).add(item.id));
        } catch {
            // An unavailable thumbnail should never interrupt playback.
        } finally {
            checkingThumbnails.current.delete(item.id);
        }
    }

    function showItem(item: GalleryItem) {
        setSelection((current) => (current ? { ...current, itemId: item.id } : null));
    }

    function refreshAfterDelete() {
        itemWasDeleted.current = true;
        setSelection(null);
        if (media.data.length === 1 && media.prev_page_url) {
            router.visit(media.prev_page_url, { only: ['media'], preserveScroll: true, preserveState: true });
        } else {
            router.reload({ only: ['media'] });
        }
    }

    return (
        <AppLayout>
            <Head title="Gallery" />
            <header className="flex flex-wrap items-end justify-between gap-4">
                <h1
                    ref={galleryTitle}
                    tabIndex={-1}
                    className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl"
                >
                    Gallery
                </h1>
                <FileUploadDialog
                    destination={{ id: null, label: 'Files' }}
                    maxFileBytes={max_file_bytes}
                    disabled={selected !== undefined}
                    onFinished={() => {
                        if (media.current_page > 1) {
                            router.visit('/dashboard/gallery', {
                                only: ['media'],
                                preserveScroll: true,
                                preserveState: true,
                            });
                        } else {
                            router.reload({ only: ['media'] });
                        }
                    }}
                />
            </header>

            <ManagerBrowser
                label="Gallery browser"
                toolbar={
                    media.total > 0 && (
                        <>
                            <span className="text-sm text-muted-foreground">
                                {media.total} {media.total === 1 ? 'item' : 'items'}
                            </span>
                            <ToggleGroup
                                aria-label="Gallery view"
                                value={[view]}
                                onValueChange={([next]) => {
                                    if (next === 'grid' || next === 'list') setView(next);
                                }}
                                variant="outline"
                                spacing={0}
                            >
                                <ToggleGroupItem value="grid" aria-label="Grid view">
                                    <LayoutGridIcon data-icon="inline-start" />
                                    Grid
                                </ToggleGroupItem>
                                <ToggleGroupItem value="list" aria-label="List view">
                                    <ListIcon data-icon="inline-start" />
                                    List
                                </ToggleGroupItem>
                            </ToggleGroup>
                        </>
                    )
                }
                footer={media.last_page > 1 && <GalleryPagination media={media} />}
            >
                {media.data.length > 0 && (
                    <Dialog
                        open={selected !== undefined}
                        triggerId={selection?.triggerId}
                        onOpenChange={(open, { trigger }) => {
                            if (!open) {
                                setSelection(null);
                                return;
                            }
                            const itemId = trigger?.getAttribute('data-gallery-media-id');
                            if (trigger && itemId) {
                                itemWasDeleted.current = false;
                                setSelection({ itemId: Number(itemId), triggerId: trigger.id });
                            }
                        }}
                    >
                        {view === 'grid' ? (
                            <GalleryGrid media={media.data} availableThumbnails={availableThumbnails} />
                        ) : (
                            <GalleryList media={media.data} />
                        )}
                        <MediaLightbox
                            file={selected}
                            onPrevious={index > 0 ? () => showItem(previews[index - 1]) : undefined}
                            onNext={
                                index >= 0 && index < previews.length - 1
                                    ? () => showItem(previews[index + 1])
                                    : undefined
                            }
                            onDeleted={refreshAfterDelete}
                            finalFocus={() => (itemWasDeleted.current ? galleryTitle.current : true)}
                            onFirstVideoFrame={
                                canCaptureThumbnail ? (video) => void saveMissingThumbnail(selected, video) : undefined
                            }
                        />
                    </Dialog>
                )}

                {media.total === 0 && (
                    <Empty className="min-h-72">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <ImageIcon aria-hidden="true" />
                            </EmptyMedia>
                            <EmptyTitle>No images or videos yet</EmptyTitle>
                            <EmptyDescription>Drop images or videos here to upload them.</EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                )}
            </ManagerBrowser>
        </AppLayout>
    );
}

function GalleryGrid({ media, availableThumbnails }: { media: GalleryItem[]; availableThumbnails: Set<number> }) {
    return (
        <ul className="grid grid-cols-2 gap-3 p-3 @lg:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] @lg:gap-4 @lg:p-4">
            {media.map((item, position) => (
                <li key={item.id} className="min-w-0">
                    <Card size="sm" className="group/tile relative h-full gap-0 border py-0">
                        <div className="grid aspect-[4/3] place-items-center overflow-hidden bg-muted">
                            {item.sources.thumbnail || (item.sources.original && !isHeif(item.mime_type)) ? (
                                <ImagePreview
                                    key={availableThumbnails.has(item.id) ? 'available' : 'initial'}
                                    sources={item.sources}
                                    mimeType={item.mime_type}
                                    alt=""
                                    className="size-full object-cover transition-transform duration-200 motion-safe:group-hover/tile:scale-105"
                                    fallback={
                                        <FileTypeIcon name={item.name} mimeType={item.mime_type} className="size-12" />
                                    }
                                    preferThumbnail
                                    priority={position === 0}
                                />
                            ) : (
                                <FileTypeIcon name={item.name} mimeType={item.mime_type} className="size-12" />
                            )}
                        </div>
                        <CardContent className="grid min-w-0 gap-2 p-3">
                            <CardTitle className="truncate text-sm" title={item.name}>
                                {item.name}
                            </CardTitle>
                            <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className="text-xs text-muted-foreground tabular-nums">
                                    {formatBytes(item.size)}
                                </span>
                                <VisibilityBadge isPublic={item.is_public} />
                            </div>
                        </CardContent>
                        <GalleryItemAction
                            item={item}
                            className="absolute inset-0 w-full rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        />
                    </Card>
                </li>
            ))}
        </ul>
    );
}

function GalleryList({ media }: { media: GalleryItem[] }) {
    return (
        <Table className="table-fixed">
            <TableCaption className="sr-only">Gallery media</TableCaption>
            <TableHeader className="bg-muted/40">
                <TableRow>
                    <TableHead scope="col" className="pl-4">
                        Name
                    </TableHead>
                    <TableHead scope="col" className="hidden w-24 text-right @sm:table-cell">
                        Size
                    </TableHead>
                    <TableHead scope="col" className="hidden w-27 pr-4 @sm:table-cell">
                        Visibility
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {media.map((item) => (
                    <TableRow key={item.id}>
                        <TableHead scope="row" className="h-auto py-1.5 pl-4">
                            <div className="flex min-w-0 items-center gap-2.5">
                                <FileTypeIcon name={item.name} mimeType={item.mime_type} />
                                <div className="grid min-w-0 justify-items-start">
                                    <GalleryItemAction
                                        item={item}
                                        className="block max-w-full truncate text-left underline-offset-3 hover:underline"
                                    >
                                        {item.name}
                                    </GalleryItemAction>
                                    <span className="text-xs font-normal text-muted-foreground @sm:hidden">
                                        {formatBytes(item.size)} · {item.is_public ? 'Public' : 'Private'}
                                    </span>
                                </div>
                            </div>
                        </TableHead>
                        <TableCell className="hidden text-right text-muted-foreground tabular-nums @sm:table-cell">
                            {formatBytes(item.size)}
                        </TableCell>
                        <TableCell className="hidden pr-4 @sm:table-cell">
                            <VisibilityBadge isPublic={item.is_public} />
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

function GalleryItemAction({
    item,
    className,
    children,
}: {
    item: GalleryItem;
    className: string;
    children?: ReactNode;
}) {
    if (canPreview(item)) {
        return (
            <DialogTrigger
                id={`gallery-media-${item.id}`}
                data-gallery-media-id={item.id}
                aria-label={`View ${item.name}`}
                className={className}
                title={item.name}
            >
                {children}
            </DialogTrigger>
        );
    }

    return (
        <a
            href={`/library/files/${item.id}/download`}
            download
            aria-label={`Download ${item.name}`}
            className={className}
            title={item.name}
        >
            {children}
        </a>
    );
}

function GalleryPagination({ media }: { media: GalleryPage }) {
    return (
        <nav aria-label="Gallery pages" className="flex w-full flex-wrap items-center justify-between gap-3">
            <span>
                Page {media.current_page} of {media.last_page}
            </span>
            <div className="flex gap-2">
                {media.prev_page_url && (
                    <ButtonLink href={media.prev_page_url} preserveState variant="outline" size="sm">
                        <ChevronLeftIcon data-icon="inline-start" />
                        Previous
                    </ButtonLink>
                )}
                {media.next_page_url && (
                    <ButtonLink href={media.next_page_url} preserveState variant="outline" size="sm">
                        Next
                        <ChevronRightIcon data-icon="inline-end" />
                    </ButtonLink>
                )}
            </div>
        </nav>
    );
}

function canPreview(item: GalleryItem): item is GalleryItem & { preview_kind: 'image' | 'video' } {
    return item.preview_kind === 'image' || item.preview_kind === 'video';
}
