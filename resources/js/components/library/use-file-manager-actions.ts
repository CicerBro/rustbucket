import { useRef, useState } from 'react';

import { completedFileIds } from '@/components/library/file-selection';
import { foldersEndpoint, type Folder } from '@/components/library/folders';
import { errorMessage, filesEndpoint, type FileItem } from '@/components/library/items';
import { toast } from '@/components/ui/toast';
import { ApiError, requestJson } from '@/lib/api';
import { notifyCopied } from '@/lib/toast';

export type Removal = { kind: 'files'; ids: number[]; name?: string } | { kind: 'folder'; folder: Folder };

export function useFileManagerActions({
    refresh,
    clearSelection,
    onFilesRemoved,
    onFolderRemoved,
    onFolderChanged,
}: {
    refresh: () => void;
    clearSelection: () => void;
    onFilesRemoved: (ids: number[]) => void;
    onFolderRemoved: () => void;
    onFolderChanged: (folder: Folder) => void;
}) {
    const [removal, setRemoval] = useState<Removal>();
    const [removalError, setRemovalError] = useState('');
    const [removing, setRemoving] = useState(false);
    const [pendingAction, setPendingAction] = useState(false);
    const removalInFlight = useRef(false);
    const actionInFlight = useRef(false);

    function requestRemoval(item: Removal) {
        setRemovalError('');
        setRemoval(item);
    }

    async function confirmRemoval() {
        if (!removal || removalInFlight.current) return;
        removalInFlight.current = true;
        setRemoving(true);
        setRemovalError('');
        try {
            if (removal.kind === 'folder') {
                await requestJson(`${foldersEndpoint}/${removal.folder.id}`, { method: 'DELETE' });
                onFolderRemoved();
                toast.add({ title: 'Folder deleted', type: 'success' });
            } else {
                const outcome = await requestJson<{ remaining_ids: number[] } | undefined>(filesEndpoint, {
                    method: 'DELETE',
                    body: { ids: removal.ids },
                });
                if (outcome) {
                    setRemoval({ ...removal, ids: outcome.remaining_ids });
                    setRemovalError('The deletion could not finish. Try again to delete the remaining files.');
                    onFilesRemoved(completedFileIds(removal.ids, outcome.remaining_ids));
                    return;
                }
                onFilesRemoved(removal.ids);
                toast.add({ title: removal.ids.length === 1 ? 'File deleted' : 'Files deleted', type: 'success' });
            }
            setRemoval(undefined);
        } catch (failure) {
            if (failure instanceof ApiError && failure.status === 404) {
                setRemoval(undefined);
                clearSelection();
                refresh();
                toast.add({
                    title: 'Selection changed',
                    description: 'Refresh your selection and try again.',
                    type: 'error',
                });
            } else {
                setRemovalError(errorMessage(failure));
            }
        } finally {
            removalInFlight.current = false;
            setRemoving(false);
        }
    }

    async function runAction(action: () => Promise<void>, errorTitle = 'Action failed') {
        if (actionInFlight.current) return;
        actionInFlight.current = true;
        setPendingAction(true);
        try {
            await action();
        } catch (failure) {
            toast.add({ title: errorTitle, description: errorMessage(failure), type: 'error' });
        } finally {
            actionInFlight.current = false;
            setPendingAction(false);
        }
    }

    async function copy(url: string) {
        try {
            await navigator.clipboard.writeText(url);
            notifyCopied();
        } catch {
            toast.add({ title: 'Could not copy the link', type: 'error' });
        }
    }

    function shareFolder(folder: Folder, makePublic: boolean) {
        const path = `${foldersEndpoint}/${folder.id}/share`;
        void runAction(async () => {
            if (makePublic) {
                const link = await requestJson<{ token: string; url: string }>(path, { method: 'PUT' });
                onFolderChanged({ ...folder, share_token: link.token });
                if (!folder.share_token) {
                    toast.add({
                        title: 'Folder is public',
                        description: 'The link lists its public files.',
                        type: 'success',
                    });
                }
                await copy(link.url);
            } else {
                await requestJson(path, { method: 'DELETE' });
                onFolderChanged({ ...folder, share_token: null });
                toast.add({ title: 'Folder is private', type: 'success' });
            }
        });
    }

    function changeFileVisibility(file: FileItem) {
        void runAction(async () => {
            const updated = await requestJson<FileItem>(`${filesEndpoint}/${file.id}`, {
                method: 'PATCH',
                body: { is_public: !file.is_public },
            });
            refresh();
            toast.add({
                title: updated.is_public ? 'File is public' : 'File is private',
                type: 'success',
            });
        });
    }

    function removeFileFromFolder(folder: Folder, file: FileItem) {
        void runAction(async () => {
            await requestJson(`${foldersEndpoint}/${folder.id}/files/${file.id}`, { method: 'DELETE' });
            onFilesRemoved([file.id]);
            toast.add({ title: 'Removed from folder', description: file.name, type: 'success' });
        });
    }

    return {
        removal,
        removalError,
        removing,
        pendingAction,
        requestRemoval,
        confirmRemoval,
        closeRemoval: () => setRemoval(undefined),
        runAction,
        copy,
        shareFolder,
        changeFileVisibility,
        removeFileFromFolder,
    };
}
