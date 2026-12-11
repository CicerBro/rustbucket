import { Head } from '@inertiajs/react';
import { ArrowLeftIcon, CopyIcon, DownloadIcon, ExternalLinkIcon } from 'lucide-react';
import { useState } from 'react';

import { ButtonLink } from '@/components/button-link';
import { ImagePreview, type ImageSources } from '@/components/library/image-preview';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';

type FileDetails = {
    id: number;
    name: string;
    mime_type: string;
    size: number;
    is_public: boolean;
    created_at: string;
    url: string | null;
    tags: { id: number; name: string }[];
};

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function File({ file, sources }: { file: FileDetails; sources: ImageSources }) {
    const [copyError, setCopyError] = useState('');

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
            <header className="grid min-w-0 gap-3">
                <ButtonLink href="/dashboard/files" variant="ghost" className="w-fit -ml-2">
                    <ArrowLeftIcon data-icon="inline-start" />
                    Files
                </ButtonLink>
                <div className="flex flex-wrap items-center gap-3">
                    <h1 className="min-w-0 font-heading text-3xl font-semibold tracking-tight wrap-anywhere sm:text-4xl">
                        {file.name}
                    </h1>
                    <Badge variant="outline">{file.is_public ? 'Public' : 'Private'}</Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                    <a href={`/library/files/${file.id}/download`} className={buttonVariants()}>
                        <DownloadIcon data-icon="inline-start" />
                        Download
                    </a>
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
                    <Alert variant="destructive">
                        <AlertDescription>{copyError}</AlertDescription>
                    </Alert>
                )}
            </header>

            {(sources.original || sources.thumbnail || file.mime_type.startsWith('image/')) && (
                <Card className="flex min-h-28 items-center justify-center bg-muted/50 p-0">
                    <ImagePreview
                        key={file.id}
                        sources={sources}
                        alt={`Preview of ${file.name}`}
                        className="max-h-[70vh] max-w-full object-contain"
                        priority
                    />
                </Card>
            )}

            <Card>
                <CardHeader>
                    <CardTitle role="heading" aria-level={2}>
                        File details
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                        <div className="min-w-0">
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
                                <time dateTime={file.created_at}>{date.format(new Date(file.created_at))}</time>
                            </dd>
                        </div>
                        {file.tags.length > 0 && (
                            <div className="col-span-full grid gap-1">
                                <dt className="text-muted-foreground">Tags</dt>
                                <dd className="flex flex-wrap gap-1.5">
                                    {file.tags.map((tag) => (
                                        <Badge key={tag.id} variant="secondary">
                                            {tag.name}
                                        </Badge>
                                    ))}
                                </dd>
                            </div>
                        )}
                    </dl>
                </CardContent>
            </Card>
        </AppLayout>
    );
}
