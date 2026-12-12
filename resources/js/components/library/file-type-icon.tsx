import { FileIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const colors = {
    image: 'text-violet-600 dark:text-violet-400',
    video: 'text-fuchsia-600 dark:text-fuchsia-400',
    audio: 'text-cyan-700 dark:text-cyan-400',
    pdf: 'text-rose-600 dark:text-rose-400',
    document: 'text-blue-600 dark:text-blue-400',
    spreadsheet: 'text-emerald-700 dark:text-emerald-400',
    presentation: 'text-orange-700 dark:text-orange-400',
    archive: 'text-amber-700 dark:text-amber-400',
    default: 'text-muted-foreground',
};

const extensions: Record<string, keyof typeof colors> = {
    avif: 'image',
    gif: 'image',
    heic: 'image',
    jpeg: 'image',
    jpg: 'image',
    png: 'image',
    svg: 'image',
    webp: 'image',
    mkv: 'video',
    mov: 'video',
    mp4: 'video',
    webm: 'video',
    flac: 'audio',
    m4a: 'audio',
    mp3: 'audio',
    wav: 'audio',
    pdf: 'pdf',
    txt: 'document',
    md: 'document',
    rtf: 'document',
    doc: 'document',
    docx: 'document',
    odt: 'document',
    csv: 'spreadsheet',
    tsv: 'spreadsheet',
    xls: 'spreadsheet',
    xlsx: 'spreadsheet',
    ods: 'spreadsheet',
    ppt: 'presentation',
    pptx: 'presentation',
    odp: 'presentation',
    zip: 'archive',
    rar: 'archive',
    '7z': 'archive',
    gz: 'archive',
    tar: 'archive',
};

export function FileTypeIcon({
    name,
    mimeType = '',
    className,
}: {
    name: string;
    mimeType?: string;
    className?: string;
}) {
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
    const media = mimeType.split('/')[0];
    const family =
        media === 'image' || media === 'video' || media === 'audio'
            ? media
            : mimeType === 'application/pdf'
              ? 'pdf'
              : Object.hasOwn(extensions, extension)
                ? extensions[extension]
                : 'default';
    const label = /^[a-z0-9]{1,4}$/.test(extension) ? extension.toUpperCase() : '';

    return (
        <span
            aria-hidden="true"
            className={cn('relative inline-grid size-8 shrink-0 place-items-center', colors[family], className)}
        >
            <FileIcon className="size-[87.5%]" strokeWidth={1.4} />
            {label && (
                <span className="absolute inset-x-0 bottom-[22%] text-center text-[7px] leading-none font-bold">
                    {label}
                </span>
            )}
        </span>
    );
}
