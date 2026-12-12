import { usePage } from '@inertiajs/react';
import { CloudUpload } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { UploadBox } from '@/components/upload-box';

function subscribeToHash(callback: () => void) {
    window.addEventListener('hashchange', callback);
    return () => window.removeEventListener('hashchange', callback);
}

export function FileUploadDialog({
    destination,
    maxFileBytes,
    onFinished,
    disabled,
}: {
    destination: { id: number | null; label: string };
    maxFileBytes: number;
    onFinished: () => void;
    disabled: boolean;
}) {
    const popup = useRef<HTMLDivElement>(null);
    const [opened, setOpened] = useState<boolean>();
    const [uploading, setUploading] = useState(false);
    const [draggingFiles, setDraggingFiles] = useState(false);
    const [droppedFiles, setDroppedFiles] = useState<File[]>();
    const { url } = usePage();
    const hash = useSyncExternalStore(
        subscribeToHash,
        () => window.location.hash,
        () => '',
    );
    const open = (opened ?? (hash === '#upload' || url.endsWith('#upload'))) || draggingFiles;

    useEffect(() => {
        let leaveTimer: number | undefined;

        function canUpload() {
            const modal = document.querySelector('[aria-modal="true"]');
            return !disabled && (!modal || modal === popup.current);
        }

        function trackDrag(event: DragEvent) {
            if (!event.dataTransfer?.types.includes('Files')) return;

            event.preventDefault();
            if (!canUpload()) return;

            window.clearTimeout(leaveTimer);
            event.dataTransfer.dropEffect = 'copy';
            setDraggingFiles(true);
        }

        function stopDrag() {
            window.clearTimeout(leaveTimer);
            setDraggingFiles(false);
        }

        function leavePage(event: DragEvent) {
            if (event.relatedTarget instanceof Node && document.contains(event.relatedTarget)) return;

            window.clearTimeout(leaveTimer);
            leaveTimer = window.setTimeout(stopDrag, 100);
        }

        function drop(event: DragEvent) {
            const transfer = event.dataTransfer;
            if (!(transfer?.files.length || transfer?.types.includes('Files'))) return;

            event.preventDefault();
            stopDrag();
            if (!transfer.files.length || !canUpload()) return;

            setDroppedFiles(Array.from(transfer.files));
            setOpened(true);
        }

        window.addEventListener('dragenter', trackDrag, true);
        window.addEventListener('dragover', trackDrag, true);
        window.addEventListener('dragleave', leavePage, true);
        window.addEventListener('dragend', stopDrag, true);
        window.addEventListener('drop', drop, true);
        return () => {
            window.clearTimeout(leaveTimer);
            window.removeEventListener('dragenter', trackDrag, true);
            window.removeEventListener('dragover', trackDrag, true);
            window.removeEventListener('dragleave', leavePage, true);
            window.removeEventListener('dragend', stopDrag, true);
            window.removeEventListener('drop', drop, true);
        };
    }, [disabled]);

    function changeOpen(nextOpen: boolean) {
        if (!nextOpen && uploading) return;
        setOpened(nextOpen);
        if (nextOpen) return;

        setDroppedFiles(undefined);
        setDraggingFiles(false);
        if (window.location.hash === '#upload') {
            window.history.replaceState(
                window.history.state,
                '',
                `${window.location.pathname}${window.location.search}`,
            );
        }
    }

    return (
        <Dialog open={open} onOpenChange={changeOpen}>
            <DialogTrigger render={<Button title="Choose files or drop them anywhere on this page" />}>
                <CloudUpload data-icon="inline-start" /> Upload
            </DialogTrigger>
            <DialogContent
                ref={popup}
                showCloseButton={!uploading}
                className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] grid-cols-1 overflow-y-auto sm:max-w-3xl"
            >
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <CloudUpload className="size-5 text-primary-text" aria-hidden="true" />
                        Upload files
                    </DialogTitle>
                    <DialogDescription className="sr-only">
                        Choose files or paste them from your clipboard.
                    </DialogDescription>
                </DialogHeader>
                <UploadBox
                    destination={destination}
                    maxFileBytes={maxFileBytes}
                    onFinished={onFinished}
                    onWorkingChange={setUploading}
                    pageDrop={{ files: droppedFiles, dragging: draggingFiles }}
                />
            </DialogContent>
        </Dialog>
    );
}
