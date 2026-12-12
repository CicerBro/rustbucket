import { ImageIcon } from 'lucide-react';
import { useState } from 'react';

export type ImageSources = { thumbnail: string | null; original: string | null };

export function ImagePreview({
    sources,
    mimeType = '',
    alt,
    className,
    preferThumbnail = false,
    priority = false,
}: {
    sources: ImageSources;
    mimeType?: string;
    alt: string;
    className: string;
    preferThumbnail?: boolean;
    priority?: boolean;
}) {
    const [failures, setFailures] = useState<string[]>([]);
    const heif = /^image\/hei[cf](?:-sequence)?$/.test(mimeType);
    const original = preferThumbnail && heif ? null : sources.original;
    const candidates = preferThumbnail ? [sources.thumbnail, original] : [original, sources.thumbnail];
    const source = candidates.find((candidate) => candidate !== null && !failures.includes(candidate));

    if (!source) {
        return (
            <div className="flex size-full min-h-28 flex-col items-center justify-center gap-2 text-muted-foreground">
                <ImageIcon className="size-6" aria-hidden="true" />
                <span className="text-xs">Preview unavailable</span>
            </div>
        );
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
