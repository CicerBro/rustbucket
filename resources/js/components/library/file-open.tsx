import { useState } from 'react';

import { MediaLightbox } from '@/components/library/gallery-lightbox';
import type { PreviewFile } from '@/components/library/items';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export function FileOpen({
    file,
    className,
    onDeleted,
}: {
    file: PreviewFile;
    className?: string;
    onDeleted: () => void;
}) {
    const [open, setOpen] = useState(false);
    const classes = cn('text-start wrap-anywhere underline-offset-3 hover:underline', className);

    if (!file.preview_kind) {
        return (
            <a href={`/library/files/${file.id}/download`} className={classes} download>
                {file.name}
            </a>
        );
    }

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger className={classes}>{file.name}</DialogTrigger>
            <MediaLightbox
                file={open ? { ...file, preview_kind: file.preview_kind } : undefined}
                onDeleted={() => {
                    setOpen(false);
                    onDeleted();
                }}
            />
        </Dialog>
    );
}
