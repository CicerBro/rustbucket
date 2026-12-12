import { useState, type FormEvent } from 'react';

import { ButtonLink } from '@/components/button-link';
import { FolderSelect, useFolders } from '@/components/library/folder-select';
import { errorMessage } from '@/components/library/items';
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
import { requestJson } from '@/lib/api';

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
    const folderResult = useFolders();
    const result = folderResult && {
        ...folderResult,
        folders: folderResult.folders.filter((folder) => folder.id !== currentFolderId),
    };
    const [folder, setFolder] = useState<number | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    async function addFile(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving || folder === null) return;

        setSaving(true);
        setError('');
        setNotice('');
        try {
            await requestJson(`/library/folders/${folder}/files/${file.id}`, { method: 'PUT' });
            const name = result?.folders.find((item) => item.id === folder)?.name;
            setNotice(name ? `Added to ${name}.` : 'Added to folder.');
            onAdded?.();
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
                {result && !result.error && result.folders.length === 0 ? (
                    <>
                        <p className="text-sm text-muted-foreground">
                            {currentFolderId
                                ? 'Create another folder to add this file there.'
                                : 'Create a folder to organize this file.'}
                        </p>
                        <DialogFooter>
                            <ButtonLink href="/dashboard/files" variant="outline">
                                Open Files
                            </ButtonLink>
                        </DialogFooter>
                    </>
                ) : (
                    <form className="flex flex-col gap-4" onSubmit={(event) => void addFile(event)}>
                        <FolderSelect
                            label="Folder"
                            result={result}
                            value={folder}
                            onChange={setFolder}
                            disabled={saving}
                        />
                        {notice && (
                            <p role="status" className="text-sm text-muted-foreground">
                                {notice}
                            </p>
                        )}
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
                )}
            </DialogContent>
        </Dialog>
    );
}
