import { useId, useState, type FormEvent, type ReactNode } from 'react';

import { FileTypeIcon } from '@/components/library/file-type-icon';
import { errorMessage, type FileItem } from '@/components/library/items';
import { ManagerPagination, useManagerPage } from '@/components/library/manager-list';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';

export type Folder = {
    id: number;
    name: string;
    share_token: string | null;
    created_at: string;
    updated_at: string;
};

export const foldersEndpoint = '/library/folders';

export function ManagerError({ message }: { message?: string }) {
    if (!message) return null;
    return (
        <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
        </Alert>
    );
}

export function FolderEditor({
    folder,
    close,
    onSaved,
}: {
    folder?: Folder;
    close: () => void;
    onSaved: (folder: Folder) => void;
}) {
    const fieldId = useId();
    const [name, setName] = useState(folder?.name ?? '');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!name.trim() || pending) return;
        setPending(true);
        setError('');
        try {
            const result = await requestJson<Folder>(folder ? `${foldersEndpoint}/${folder.id}` : foldersEndpoint, {
                method: folder ? 'PATCH' : 'POST',
                body: { name: name.trim() },
            });
            onSaved(result);
        } catch (failure) {
            setError(
                failure instanceof ApiError ? (failure.fields.name?.[0] ?? failure.message) : errorMessage(failure),
            );
        } finally {
            setPending(false);
        }
    }

    return (
        <Dialog open onOpenChange={(open) => !open && !pending && close()}>
            <DialogContent showCloseButton={!pending}>
                <DialogHeader>
                    <DialogTitle>{folder ? 'Rename folder' : 'New folder'}</DialogTitle>
                </DialogHeader>
                <form className="grid gap-4" onSubmit={(event) => void save(event)}>
                    <Field>
                        <FieldLabel htmlFor={fieldId}>Folder name</FieldLabel>
                        <Input
                            id={fieldId}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            autoComplete="off"
                            maxLength={120}
                            disabled={pending}
                            required
                        />
                    </Field>
                    <ManagerError message={error} />
                    <DialogFooter>
                        <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
                        <Button type="submit" disabled={pending || !name.trim()}>
                            {pending && <Spinner data-icon="inline-start" />}
                            {folder ? 'Save name' : 'Create folder'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

export function ManagerConfirmation({
    title,
    description,
    label,
    error,
    pending,
    close,
    onConfirm,
}: {
    title: string;
    description: ReactNode;
    label: string;
    error?: string;
    pending: boolean;
    close: () => void;
    onConfirm: () => void;
}) {
    return (
        <AlertDialog open onOpenChange={(open) => !open && !pending && close()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle className="wrap-anywhere">{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                <ManagerError message={error} />
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" disabled={pending} onClick={onConfirm}>
                        {pending && <Spinner data-icon="inline-start" />}
                        {label}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

export function AddExistingFiles({
    folder,
    close,
    onAdded,
}: {
    folder: Folder;
    close: () => void;
    onAdded: () => void;
}) {
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [pending, setPending] = useState<number>();
    const [error, setError] = useState('');
    const [added, setAdded] = useState(() => new Set<number>());
    const query = new URLSearchParams({ page: String(page), exclude_folder_id: String(folder.id) });
    if (search.trim()) query.set('q', search.trim());
    const result = useManagerPage<FileItem>(`/library/files?${query}`, 0);

    async function add(file: FileItem) {
        setPending(file.id);
        setError('');
        try {
            await requestJson(`${foldersEndpoint}/${folder.id}/files/${file.id}`, { method: 'PUT' });
            setAdded((previous) => new Set(previous).add(file.id));
            onAdded();
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setPending(undefined);
        }
    }

    return (
        <Dialog open onOpenChange={(open) => !open && pending === undefined && close()}>
            <DialogContent className="sm:max-w-xl" showCloseButton={pending === undefined}>
                <DialogHeader>
                    <DialogTitle>Add existing files</DialogTitle>
                    <DialogDescription className="wrap-anywhere">
                        Choose files to add to {folder.name}.
                    </DialogDescription>
                </DialogHeader>
                <Input
                    type="search"
                    aria-label="Search existing files"
                    placeholder="Search existing files"
                    maxLength={255}
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                />
                <ManagerError message={error || result?.error} />
                {!result && <Spinner role="status" aria-label="Loading files" />}
                {result?.page?.data.length === 0 && <p className="text-muted-foreground">No matching files.</p>}
                {result?.page && (
                    <>
                        <ul className="max-h-[45dvh] divide-y overflow-y-auto" aria-label="Available files">
                            {result.page.data.map((file) => (
                                <li key={file.id} className="flex min-w-0 items-center gap-3 py-2">
                                    <FileTypeIcon name={file.name} mimeType={file.mime_type} className="size-7" />
                                    <span className="min-w-0 flex-1 truncate" title={file.name}>
                                        {file.name}
                                    </span>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={pending !== undefined || added.has(file.id)}
                                        aria-label={`${added.has(file.id) ? 'Added' : 'Add'} ${file.name}`}
                                        onClick={() => void add(file)}
                                    >
                                        {pending === file.id && <Spinner data-icon="inline-start" />}
                                        {added.has(file.id) ? 'Added' : 'Add'}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                        <ManagerPagination page={result.page} label="Files" onChange={setPage} />
                    </>
                )}
                <DialogFooter>
                    <DialogClose render={<Button disabled={pending !== undefined} />}>Done</DialogClose>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
