import { Head, router } from '@inertiajs/react';
import { ChevronLeftIcon, ChevronRightIcon, ImageIcon } from 'lucide-react';
import { useRef, useState } from 'react';

import { ButtonLink } from '@/components/button-link';
import { MediaLightbox, type LightboxMedia } from '@/components/library/gallery-lightbox';
import { ImagePreview, type ImageSources } from '@/components/library/image-preview';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/format-bytes';

type GalleryImage = Omit<LightboxMedia, 'preview_kind' | 'sources'> & {
    preview_kind: 'image' | null;
    sources: ImageSources;
};

type GalleryPage = {
    data: GalleryImage[];
    current_page: number;
    last_page: number;
    next_page_url: string | null;
    prev_page_url: string | null;
    total: number;
};

export default function Gallery({ images }: { images: GalleryPage }) {
    const galleryTitle = useRef<HTMLHeadingElement>(null);
    const imageWasDeleted = useRef(false);
    const [selection, setSelection] = useState<{ imageId: number; triggerId: string } | null>(null);
    const previews = images.data.filter(canPreview);
    const index = previews.findIndex((image) => image.id === selection?.imageId);
    const selected = index >= 0 ? previews[index] : undefined;

    function showImage(image: GalleryImage) {
        setSelection((current) => (current ? { ...current, imageId: image.id } : null));
    }

    function refreshAfterDelete() {
        imageWasDeleted.current = true;
        setSelection(null);
        if (images.data.length === 1 && images.prev_page_url) {
            router.visit(images.prev_page_url, { only: ['images'], preserveScroll: true });
        } else {
            router.reload({ only: ['images'] });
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
                {images.total > 0 && (
                    <ButtonLink href="/dashboard/files#upload" variant="outline">
                        Upload images
                    </ButtonLink>
                )}
            </header>

            {images.data.length > 0 && (
                <Dialog
                    open={selected !== undefined}
                    triggerId={selection?.triggerId}
                    onOpenChange={(open, { trigger }) => {
                        if (!open) {
                            setSelection(null);
                            return;
                        }
                        const imageId = trigger?.getAttribute('data-image-id');
                        if (trigger && imageId) {
                            imageWasDeleted.current = false;
                            setSelection({ imageId: Number(imageId), triggerId: trigger.id });
                        }
                    }}
                >
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-4 lg:grid-cols-[repeat(auto-fill,minmax(min(100%,12rem),1fr))]">
                        {images.data.map((image, position) => (
                            <li key={image.id} className="min-w-0">
                                <Card className="relative h-full gap-0 p-0 transition-colors hover:bg-accent">
                                    <div className="aspect-[4/3] overflow-hidden bg-muted/50">
                                        <ImagePreview
                                            sources={image.sources}
                                            mimeType={image.mime_type}
                                            alt=""
                                            className="size-full object-cover"
                                            preferThumbnail
                                            priority={position === 0}
                                        />
                                    </div>
                                    <CardContent className="grid min-w-0 gap-1.5 px-3 py-3">
                                        <span className="truncate font-medium" title={image.name}>
                                            {image.name}
                                        </span>
                                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                                            {formatBytes(image.size)}
                                            <Badge variant="outline">{image.is_public ? 'Public' : 'Private'}</Badge>
                                        </div>
                                    </CardContent>
                                    {canPreview(image) ? (
                                        <DialogTrigger
                                            id={`gallery-image-${image.id}`}
                                            data-image-id={image.id}
                                            aria-label={`View ${image.name}`}
                                            className={cardAction}
                                        />
                                    ) : (
                                        <a
                                            href={`/library/files/${image.id}/download`}
                                            download
                                            aria-label={`Download ${image.name}`}
                                            className={cardAction}
                                        />
                                    )}
                                </Card>
                            </li>
                        ))}
                    </ul>
                    <MediaLightbox
                        file={selected}
                        onPrevious={index > 0 ? () => showImage(previews[index - 1]) : undefined}
                        onNext={
                            index >= 0 && index < previews.length - 1 ? () => showImage(previews[index + 1]) : undefined
                        }
                        onDeleted={refreshAfterDelete}
                        finalFocus={() => (imageWasDeleted.current ? galleryTitle.current : true)}
                    />
                </Dialog>
            )}

            {images.total === 0 && (
                <Empty className="min-h-72 border">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <ImageIcon aria-hidden="true" />
                        </EmptyMedia>
                        <EmptyTitle>No images yet</EmptyTitle>
                    </EmptyHeader>
                    <EmptyContent>
                        <ButtonLink href="/dashboard/files#upload">Upload images</ButtonLink>
                    </EmptyContent>
                </Empty>
            )}

            {images.last_page > 1 && (
                <nav aria-label="Gallery pages" className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm text-muted-foreground">
                        Page {images.current_page} of {images.last_page}
                    </span>
                    <div className="flex gap-2">
                        {images.prev_page_url && (
                            <ButtonLink href={images.prev_page_url} variant="outline">
                                <ChevronLeftIcon data-icon="inline-start" />
                                Previous
                            </ButtonLink>
                        )}
                        {images.next_page_url && (
                            <ButtonLink href={images.next_page_url} variant="outline">
                                Next
                                <ChevronRightIcon data-icon="inline-end" />
                            </ButtonLink>
                        )}
                    </div>
                </nav>
            )}
        </AppLayout>
    );
}

const cardAction =
    'absolute inset-0 w-full cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

function canPreview(image: GalleryImage): image is GalleryImage & { preview_kind: 'image' } {
    return image.preview_kind === 'image';
}
