export type ImageSources = { thumbnail: string | null; original: string | null };

export function isHeif(mimeType: string) {
    return /^image\/hei[cf](?:-sequence)?(?:;|$)/i.test(mimeType);
}

export function previewSources({ thumbnail, original }: ImageSources, mimeType: string, preferThumbnail = false) {
    // Only the server decoder enforces size and pixel limits for HEIF.
    if (isHeif(mimeType)) return thumbnail ? [thumbnail] : [];
    const candidates = preferThumbnail ? [thumbnail, original] : [original, thumbnail];
    return candidates.filter((source): source is string => source !== null);
}
