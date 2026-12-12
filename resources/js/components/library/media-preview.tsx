import { CircleAlertIcon } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';

import { ImagePreview } from '@/components/library/image-preview';
import type { ImageSources } from '@/components/library/image-sources';
import type { PreviewFile, PreviewKind } from '@/components/library/items';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';

export type LightboxMedia = PreviewFile & {
    preview_kind: PreviewKind;
    sources?: ImageSources;
};

const PdfPreview = lazy(() => import('./pdf-preview'));
const VideoPreview = lazy(() => import('./video-preview'));

export function MediaPreview({
    file,
    src,
    onFirstVideoFrame,
}: {
    file: LightboxMedia;
    src: string;
    onFirstVideoFrame?: (video: HTMLVideoElement) => void;
}) {
    const audio = useRef<HTMLAudioElement>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const element = audio.current;
        return () => element?.pause();
    }, []);

    if (failed) {
        return (
            <div className="p-4">
                <Alert role="alert">
                    <CircleAlertIcon />
                    <AlertDescription>
                        This file could not be played in your browser. Use Download to open it in a media player.
                    </AlertDescription>
                </Alert>
            </div>
        );
    }

    if (file.preview_kind === 'video') {
        return (
            <Suspense
                fallback={
                    <div
                        role="status"
                        className="flex aspect-video max-h-[58dvh] w-[min(100vw-2rem,56rem)] items-center justify-center gap-2 px-4 text-muted-foreground"
                    >
                        <Spinner aria-hidden="true" /> Loading video player…
                    </div>
                }
            >
                <VideoPreview
                    src={src}
                    name={file.name}
                    onError={() => setFailed(true)}
                    onFirstFrame={onFirstVideoFrame}
                />
            </Suspense>
        );
    }

    if (file.preview_kind === 'audio') {
        return (
            <div className="w-[min(74vw,28rem)] max-w-full p-3">
                <audio
                    ref={audio}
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
            mimeType={file.mime_type}
            alt={file.name}
            className="block max-h-[67dvh] max-w-full object-contain"
            priority
        />
    );
}
