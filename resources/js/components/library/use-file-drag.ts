import { useRef, useState, type DragEvent } from 'react';

import { setFileDragPreview } from '@/components/library/file-drag-preview';
import { addFilesToFolder, type Folder } from '@/components/library/folders';
import type { FileItem } from '@/components/library/items';
import { toast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api';

const fileDragType = 'application/x-rustbucket-files';

export function useFileDrag({
    enabled,
    selectedIds,
    onMoved,
    refresh,
    runAction,
}: {
    enabled: boolean;
    selectedIds: number[];
    onMoved: (ids: number[]) => void;
    refresh: () => void;
    runAction: (action: () => Promise<void>, errorTitle?: string) => Promise<void>;
}) {
    const draggingFileIds = useRef<number[]>([]);
    const [dropFolderId, setDropFolderId] = useState<number>();

    function start(event: DragEvent<HTMLTableRowElement>, file: FileItem) {
        const { currentTarget: row, target, dataTransfer } = event;
        if (!enabled || !(target instanceof Node) || !row.contains(target)) return;

        const ids = selectedIds.includes(file.id) ? selectedIds : [file.id];
        draggingFileIds.current = ids;
        dataTransfer.clearData();
        dataTransfer.effectAllowed = 'move';
        dataTransfer.setData(fileDragType, 'files');
        setFileDragPreview(dataTransfer, ids.length > 1 ? `${ids.length} files` : file.name);
    }

    function end() {
        draggingFileIds.current = [];
        setDropFolderId(undefined);
    }

    function accepts(event: DragEvent) {
        return enabled && draggingFileIds.current.length > 0 && event.dataTransfer.types.includes(fileDragType);
    }

    function drop(event: DragEvent, folder: Folder) {
        if (!accepts(event)) return;
        event.preventDefault();
        const ids = draggingFileIds.current;
        end();

        void runAction(async () => {
            const { added_ids: added, remaining_ids: remaining } = await addFilesToFolder(folder.id, ids).catch(
                (failure: unknown) => {
                    if (failure instanceof ApiError && failure.status === 404) refresh();
                    throw failure;
                },
            );
            if (added.length) onMoved(added);

            const summary = `Added ${added.length} ${added.length === 1 ? 'file' : 'files'}`;
            if (remaining.length) {
                toast.add({
                    title: added.length ? summary : 'Could not add files',
                    description: `${remaining.length} ${remaining.length === 1 ? 'file is' : 'files are'} unavailable.`,
                    type: 'error',
                });
            } else {
                toast.add({ title: `${summary} to folder`, description: folder.name, type: 'success' });
            }
        }, 'Could not add files');
    }

    function folderProps(folder: Folder) {
        return {
            'data-drop-target': dropFolderId === folder.id || undefined,
            onDragOver: (event: DragEvent) => {
                if (!accepts(event)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                if (dropFolderId !== folder.id) setDropFolderId(folder.id);
            },
            onDragLeave: (event: DragEvent) => {
                if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                setDropFolderId((current) => (current === folder.id ? undefined : current));
            },
            onDrop: (event: DragEvent) => drop(event, folder),
        };
    }

    return { start, end, folderProps };
}
