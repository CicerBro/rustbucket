import { decode } from '@discourse/heic';

self.addEventListener('message', ({ data: source }: MessageEvent<string>) => {
    void convertPreview(source);
});

async function convertPreview(source: string) {
    try {
        const response = await fetch(source);
        if (!response.ok) throw new Error('Image request failed');

        const image = await decode(await response.arrayBuffer());
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');

        context.putImageData(image, 0, 0);
        self.postMessage(await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 }));
    } catch {
        self.postMessage(null);
    }
}
