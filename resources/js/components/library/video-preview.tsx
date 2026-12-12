import {
    CaptionsIcon,
    CaptionsOffIcon,
    MaximizeIcon,
    MinimizeIcon,
    PauseIcon,
    PictureInPictureIcon,
    PictureInPicture2Icon,
    PlayIcon,
    Volume1Icon,
    Volume2Icon,
    VolumeXIcon,
} from 'lucide-react';
import {
    MediaCaptionsButton,
    MediaController,
    MediaControlBar,
    MediaFullscreenButton,
    MediaMuteButton,
    MediaPipButton,
    MediaPlaybackRateButton,
    MediaPlayButton,
    MediaTimeDisplay,
    MediaTimeRange,
    MediaVolumeRange,
} from 'media-chrome/react';
import { useEffect, useRef } from 'react';

import { cn } from '@/lib/utils';

export default function VideoPreview({
    src,
    name,
    onError,
    onFirstFrame,
}: {
    src: string;
    name: string;
    onError: () => void;
    onFirstFrame?: (video: HTMLVideoElement) => void;
}) {
    const video = useRef<HTMLVideoElement>(null);
    const frameHandled = useRef(false);
    const customControls = Boolean(globalThis.customElements?.get('media-controller'));

    useEffect(() => {
        const element = video.current;
        return () => element?.pause();
    }, []);

    useEffect(() => {
        const element = video.current;
        if (!element || !onFirstFrame || frameHandled.current) return;

        function handleFrame() {
            if (!element || frameHandled.current || element.readyState < element.HAVE_CURRENT_DATA) return;
            frameHandled.current = true;
            onFirstFrame?.(element);
        }

        element.addEventListener('loadeddata', handleFrame);
        element.addEventListener('canplay', handleFrame);
        handleFrame();
        return () => {
            element.removeEventListener('loadeddata', handleFrame);
            element.removeEventListener('canplay', handleFrame);
        };
    }, [onFirstFrame]);

    const element = (
        <video
            ref={video}
            slot="media"
            src={src}
            aria-label={name}
            controls={!customControls}
            playsInline
            preload={onFirstFrame ? 'auto' : 'metadata'}
            width={960}
            height={540}
            onError={onError}
            className="block h-auto max-h-[58dvh] w-full bg-black object-contain [media-controller:fullscreen_&]:h-full [media-controller:fullscreen_&]:max-h-none"
        />
    );

    if (!customControls) return <div className="w-[min(100vw-2rem,56rem)]">{element}</div>;

    return (
        <MediaController
            data-slot="video-preview"
            aria-label={`Video player for ${name}`}
            autohide="-1"
            className={cn(
                'w-[min(100vw-2rem,56rem)] max-w-full pb-17.5',
                '[--media-primary-color:var(--card-foreground)] [--media-secondary-color:transparent] [--media-control-hover-background:var(--muted)]',
                '[--media-control-height:1rem] [--media-control-padding:0.5rem] [--media-range-track-background:var(--border)]',
                '[--media-range-bar-color:color-mix(in_oklab,var(--primary),var(--card-foreground)_28%)] [--media-range-thumb-background:var(--media-range-bar-color)] [--media-focus-box-shadow:inset_0_0_0_2px_var(--ring)]',
            )}
        >
            {element}
            <div className="flex w-full flex-col border-t bg-card px-2 pb-1">
                <MediaTimeRange className="h-7 w-full rounded-md [--media-control-height:0.625rem]" />
                <MediaControlBar className="flex items-center *:min-h-9 *:rounded-md [&>[role=button]]:min-w-9 [&>[role=switch]]:min-w-9">
                    <MediaPlayButton>
                        <PlayIcon slot="play" aria-hidden="true" />
                        <PauseIcon slot="pause" aria-hidden="true" />
                    </MediaPlayButton>
                    <MediaMuteButton>
                        <VolumeXIcon slot="off" aria-hidden="true" />
                        <Volume1Icon slot="low" aria-hidden="true" />
                        <Volume2Icon slot="medium" aria-hidden="true" />
                        <Volume2Icon slot="high" aria-hidden="true" />
                    </MediaMuteButton>
                    <MediaVolumeRange className="hidden w-20 sm:inline-flex [&[mediavolumeunavailable]]:hidden" />
                    <MediaTimeDisplay showDuration className="me-auto text-xs tabular-nums" />
                    <MediaCaptionsButton className="[&:not([mediasubtitleslist])]:hidden aria-checked:[--media-control-background:var(--secondary)]">
                        <CaptionsIcon slot="on" aria-hidden="true" />
                        <CaptionsOffIcon slot="off" aria-hidden="true" />
                    </MediaCaptionsButton>
                    <MediaPlaybackRateButton />
                    <MediaPipButton className="[&[mediapipunavailable]]:hidden">
                        <PictureInPictureIcon slot="enter" aria-hidden="true" />
                        <PictureInPicture2Icon slot="exit" aria-hidden="true" />
                    </MediaPipButton>
                    <MediaFullscreenButton className="[&[mediafullscreenunavailable]]:hidden">
                        <MaximizeIcon slot="enter" aria-hidden="true" />
                        <MinimizeIcon slot="exit" aria-hidden="true" />
                    </MediaFullscreenButton>
                </MediaControlBar>
            </div>
        </MediaController>
    );
}
