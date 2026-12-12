import { ImageIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { Spinner } from '@/components/ui/spinner';

export type ImageSources = { thumbnail: string | null; original: string | null };

export function isHeif(mimeType: string) {
    return /^image\/hei[cf](?:-sequence)?$/.test(mimeType);
}

export function ImagePreview({
    sources,
    mimeType,
    alt,
    className,
    fallback,
    preferThumbnail = false,
    priority = false,
}: {
    sources: ImageSources;
    mimeType: string;
    alt: string;
    className: string;
    fallback?: ReactNode;
    preferThumbnail?: boolean;
    priority?: boolean;
}) {
    const [failures, setFailures] = useState<string[]>([]);
    const heif = isHeif(mimeType);
    const original = preferThumbnail && heif ? null : sources.original;
    const candidates = preferThumbnail ? [sources.thumbnail, original] : [original, sources.thumbnail];
    const source = candidates.find((candidate) => candidate !== null && !failures.includes(candidate));

    if (!source) {
        if (original && heif) {
            return <HeifPreview key={original} source={original} alt={alt} className={className} />;
        }
        return fallback ?? <UnavailablePreview />;
    }

    return (
        <img
            key={source}
            src={source}
            alt={alt}
            className={className}
            loading={priority ? undefined : 'lazy'}
            fetchPriority={priority ? 'high' : undefined}
            onError={() => setFailures((previous) => [...previous, source])}
        />
    );
}

function HeifPreview({ source, alt, className }: { source: string; alt: string; className?: string }) {
    const [preview, setPreview] = useState<string | null>();

    useEffect(() => {
        let url: string | undefined;
        let worker: Worker;
        try {
            worker = new Worker(new URL('./heif-preview.worker.ts', import.meta.url), { type: 'module' });
        } catch {
            setPreview(null);
            return;
        }

        worker.onmessage = ({ data }: MessageEvent<Blob | null>) => {
            worker.terminate();
            url = data ? URL.createObjectURL(data) : undefined;
            setPreview(url ?? null);
        };
        worker.onerror = () => {
            worker.terminate();
            setPreview(null);
        };
        worker.postMessage(source);

        return () => {
            worker.terminate();
            if (url) URL.revokeObjectURL(url);
        };
    }, [source]);

    if (preview === null) return <UnavailablePreview />;
    if (preview) return <img src={preview} alt={alt} className={className} onError={() => setPreview(null)} />;

    return (
        <div role="status" className="flex min-h-28 min-w-48 items-center justify-center gap-2 text-muted-foreground">
            <Spinner aria-hidden="true" />
            Loading image preview…
        </div>
    );
}

function UnavailablePreview() {
    return (
        <div className="flex size-full min-h-28 flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden="true" />
            <span className="text-xs">Preview unavailable</span>
        </div>
    );
}
