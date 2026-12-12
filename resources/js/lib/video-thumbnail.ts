import { requestJson } from '@/lib/api';

export function snapshotVideoFrame(video: HTMLVideoElement): HTMLCanvasElement | null {
    const { videoWidth, videoHeight } = video;
    if (!videoWidth || !videoHeight) return null;

    const scale = Math.min(1, 512 / Math.max(videoWidth, videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return null;

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
}

export function encodeVideoThumbnail(frame: HTMLCanvasElement): Promise<Blob | null> {
    return new Promise((resolve) => frame.toBlob(resolve, 'image/webp', 0.8));
}

export function storeVideoThumbnail(url: string, thumbnail: Blob) {
    const body = new FormData();
    body.set('file', thumbnail, 'thumbnail');
    return requestJson(url, { method: 'PUT', body, signal: AbortSignal.timeout(5000) });
}

export function captureVideoThumbnail(file: File): Promise<Blob | null> {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        const source = URL.createObjectURL(file);
        const timeout = window.setTimeout(() => finish(null), 3000);
        let finished = false;

        function finish(thumbnail: Blob | null) {
            if (finished) return;
            finished = true;
            window.clearTimeout(timeout);
            video.onloadeddata = null;
            video.onerror = null;
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(source);
            resolve(thumbnail);
        }

        video.preload = 'auto';
        video.muted = true;
        video.playsInline = true;
        video.onerror = () => finish(null);
        video.onloadeddata = () => {
            try {
                const frame = snapshotVideoFrame(video);
                if (!frame) return finish(null);
                void encodeVideoThumbnail(frame).then(finish, () => finish(null));
            } catch {
                finish(null);
            }
        };
        video.src = source;
    });
}
