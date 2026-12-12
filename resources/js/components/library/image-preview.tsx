import { ImageIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { previewSources, type ImageSources } from './image-sources';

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
    const source = previewSources(sources, mimeType, preferThumbnail).find(
        (candidate) => !failures.includes(candidate),
    );
    if (!source) return fallback ?? <UnavailablePreview />;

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

function UnavailablePreview() {
    return (
        <div className="flex size-full min-h-28 flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden="true" />
            <span className="text-xs">Preview unavailable. Download the file to open it.</span>
        </div>
    );
}
