import { Head, router } from '@inertiajs/react';
import {
    ArrowLeftIcon,
    CalendarDaysIcon,
    CircleAlertIcon,
    CopyIcon,
    DownloadIcon,
    ExternalLinkIcon,
    EyeIcon,
    FileTextIcon,
    HardDriveIcon,
    TagsIcon,
} from 'lucide-react';
import { useState } from 'react';

import { ButtonLink } from '@/components/button-link';
import { FileTypeIcon } from '@/components/library/file-type-icon';
import { MediaLightbox } from '@/components/library/gallery-lightbox';
import { ImagePreview } from '@/components/library/image-preview';
import type { ImageSources } from '@/components/library/image-sources';
import type { FileItem } from '@/components/library/items';
import { VisibilityBadge } from '@/components/library/visibility-badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';
import { cn } from '@/lib/utils';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function File({ file, sources }: { file: FileItem; sources: ImageSources }) {
    const [copyError, setCopyError] = useState('');
    const [previewOpen, setPreviewOpen] = useState(false);
    const hasImage = file.mime_type.startsWith('image/');

    async function copyLink() {
        if (!file.url) return;

        setCopyError('');
        try {
            await navigator.clipboard.writeText(file.url);
            notifyCopied();
        } catch {
            setCopyError('Could not copy the shared link.');
        }
    }

    return (
        <AppLayout>
            <Head title={file.name} />
            <header className="grid min-w-0 gap-4">
                <ButtonLink href="/dashboard/files" variant="ghost" className="w-fit -ml-2">
                    <ArrowLeftIcon data-icon="inline-start" />
                    Files
                </ButtonLink>
                <div className="flex min-w-0 items-start gap-4 sm:items-center">
                    <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary-text">
                        <FileTypeIcon name={file.name} mimeType={file.mime_type} />
                    </span>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                        <h1 className="min-w-0 font-heading text-3xl font-semibold tracking-tight wrap-anywhere sm:text-4xl">
                            {file.name}
                        </h1>
                        <VisibilityBadge isPublic={file.is_public} />
                    </div>
                </div>
                <div className="flex flex-wrap gap-2">
                    <a href={`/library/files/${file.id}/download`} className={buttonVariants()}>
                        <DownloadIcon data-icon="inline-start" />
                        Download
                    </a>
                    {file.preview_kind && (
                        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
                            <DialogTrigger render={<Button variant="outline" />}>
                                <EyeIcon data-icon="inline-start" />
                                Preview
                            </DialogTrigger>
                            <MediaLightbox
                                file={previewOpen ? { ...file, preview_kind: file.preview_kind, sources } : undefined}
                                onDeleted={() => {
                                    setPreviewOpen(false);
                                    router.visit('/dashboard/files', { replace: true });
                                }}
                            />
                        </Dialog>
                    )}
                    {file.url && (
                        <>
                            <a
                                href={file.url}
                                target="_blank"
                                rel="noreferrer"
                                className={buttonVariants({ variant: 'outline' })}
                            >
                                <ExternalLinkIcon data-icon="inline-start" />
                                Open shared link
                            </a>
                            <Button variant="outline" onClick={() => void copyLink()}>
                                <CopyIcon data-icon="inline-start" />
                                Copy link
                            </Button>
                        </>
                    )}
                </div>
                {copyError && (
                    <Alert variant="destructive" role="alert">
                        <CircleAlertIcon />
                        <AlertDescription>{copyError}</AlertDescription>
                    </Alert>
                )}
            </header>

            <div className={cn('grid min-w-0 items-start gap-4', hasImage && 'lg:grid-cols-[minmax(0,1fr)_20rem]')}>
                {hasImage && (
                    <Card className="min-w-0">
                        <CardHeader>
                            <CardTitle role="heading" aria-level={2}>
                                Image preview
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="flex min-h-28 items-center justify-center overflow-hidden rounded-xl border bg-muted/50">
                                <ImagePreview
                                    key={file.id}
                                    sources={sources}
                                    mimeType={file.mime_type}
                                    alt={`Preview of ${file.name}`}
                                    className="max-h-[70dvh] max-w-full object-contain"
                                    priority
                                />
                            </div>
                        </CardContent>
                    </Card>
                )}

                <Card>
                    <CardHeader>
                        <CardTitle role="heading" aria-level={2}>
                            File details
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-4">
                        <dl className={cn('grid gap-4', !hasImage && 'sm:grid-cols-3')}>
                            <div className="grid min-w-0 gap-1">
                                <dt className="flex items-center gap-2 text-muted-foreground">
                                    <FileTextIcon className="size-4" aria-hidden="true" /> File type
                                </dt>
                                <dd className="wrap-anywhere font-medium">{file.mime_type}</dd>
                            </div>
                            <div className="grid gap-1">
                                <dt className="flex items-center gap-2 text-muted-foreground">
                                    <HardDriveIcon className="size-4" aria-hidden="true" /> Size
                                </dt>
                                <dd className="font-medium tabular-nums">{formatBytes(file.size)}</dd>
                            </div>
                            <div className="grid gap-1">
                                <dt className="flex items-center gap-2 text-muted-foreground">
                                    <CalendarDaysIcon className="size-4" aria-hidden="true" /> Uploaded
                                </dt>
                                <dd className="font-medium">
                                    <time dateTime={file.created_at}>{date.format(new Date(file.created_at))}</time>
                                </dd>
                            </div>
                        </dl>
                        {file.tags.length > 0 && (
                            <>
                                <Separator />
                                <h3 className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <TagsIcon className="size-4" aria-hidden="true" /> Tags
                                </h3>
                                <ul className="flex flex-wrap gap-1.5">
                                    {file.tags.map((tag) => (
                                        <li key={tag.id}>
                                            <Badge variant="secondary">{tag.name}</Badge>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}
