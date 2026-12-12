import { useState, type FormEvent } from 'react';

import { FolderSelect } from '@/components/library/folder-select';
import { addFileToFolder } from '@/components/library/folders';
import { errorMessage } from '@/components/library/items';
import type { NamedOption } from '@/components/library/selector-options';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';

export function FileFolderEditor({
    file,
    close,
    onAdded,
    currentFolderId,
}: {
    file: { id: number; name: string };
    close: () => void;
    onAdded?: () => void;
    currentFolderId?: number;
}) {
    const [folder, setFolder] = useState<NamedOption | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    async function addFile(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving || folder === null) return;

        setSaving(true);
        setError('');
        try {
            await addFileToFolder(folder.id, file.id);
            toast.add({ title: 'File added to folder', description: folder.name, type: 'success' });
            onAdded?.();
            close();
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setSaving(false);
        }
    }

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open && !saving) close();
            }}
        >
            <DialogContent showCloseButton={!saving}>
                <DialogHeader>
                    <DialogTitle>Add to folder</DialogTitle>
                    <DialogDescription className="wrap-anywhere">{file.name}</DialogDescription>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={(event) => void addFile(event)}>
                    <FolderSelect
                        value={folder}
                        onChange={setFolder}
                        currentFolderId={currentFolderId}
                        disabled={saving}
                    />
                    {error && (
                        <Alert variant="destructive">
                            <AlertDescription>{error}</AlertDescription>
                        </Alert>
                    )}
                    <DialogFooter>
                        <DialogClose render={<Button disabled={saving} variant="outline" type="button" />}>
                            Close
                        </DialogClose>
                        <Button type="submit" disabled={saving || folder === null}>
                            {saving && <Spinner data-icon="inline-start" />}
                            Add to folder
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
