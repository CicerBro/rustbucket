import { useState, type FormEvent } from 'react';
import { errorMessage, type FileItem, type Tag } from '@/components/library/items';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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

export function FileTagEditor({
    file,
    tags,
    close,
    onCreated,
    onChanged,
}: {
    file: FileItem;
    tags: Tag[];
    close: () => void;
    onCreated: (tag: Tag) => void;
    onChanged: () => void;
}) {
    const [assigned, setAssigned] = useState(() => new Set(file.tags.map((tag) => tag.id)));
    const [name, setName] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');

    async function updateAssignment(tag: Tag, checked: boolean) {
        await requestJson(`/library/tags/${tag.id}/files/${file.id}`, { method: checked ? 'PUT' : 'DELETE' });
        setAssigned((previous) => {
            const next = new Set(previous);
            if (checked) next.add(tag.id);
            else next.delete(tag.id);
            return next;
        });
        onChanged();
    }

    async function changeTags(operation: () => Promise<void>) {
        if (pending) return;
        setPending(true);
        setError('');
        try {
            await operation();
        } catch (failure) {
            setError(
                failure instanceof ApiError ? (failure.fields.name?.[0] ?? failure.message) : errorMessage(failure),
            );
        } finally {
            setPending(false);
        }
    }

    function createTag(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const tagName = name.trim();
        if (!tagName) return;

        void changeTags(async () => {
            const tag = await requestJson<Tag>('/library/tags', { method: 'POST', body: { name: tagName } });
            onCreated(tag);
            setName('');
            await updateAssignment(tag, true);
        });
    }

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open && !pending) close();
            }}
        >
            <DialogContent showCloseButton={!pending}>
                <DialogHeader>
                    <DialogTitle>File tags</DialogTitle>
                    <DialogDescription className="wrap-anywhere">{file.name}</DialogDescription>
                </DialogHeader>
                {tags.length > 0 && (
                    <fieldset disabled={pending} className="flex max-h-56 flex-col gap-3 overflow-y-auto p-1">
                        <legend className="sr-only">Assigned tags</legend>
                        {tags.map((tag) => (
                            <Field key={tag.id} orientation="horizontal">
                                <Checkbox
                                    id={`file-tag-${tag.id}`}
                                    className="cursor-pointer"
                                    checked={assigned.has(tag.id)}
                                    disabled={pending}
                                    onCheckedChange={(checked) => void changeTags(() => updateAssignment(tag, checked))}
                                />
                                <FieldLabel
                                    htmlFor={`file-tag-${tag.id}`}
                                    className="min-w-0 cursor-pointer wrap-anywhere"
                                >
                                    {tag.name}
                                </FieldLabel>
                            </Field>
                        ))}
                    </fieldset>
                )}
                <form onSubmit={createTag}>
                    <Field>
                        <FieldLabel htmlFor="file-tag-name">New tag name</FieldLabel>
                        <div className="flex gap-2">
                            <Input
                                id="file-tag-name"
                                value={name}
                                maxLength={80}
                                onChange={(event) => setName(event.target.value)}
                                disabled={pending}
                                required
                            />
                            <Button type="submit" disabled={pending || !name.trim()}>
                                Create and assign
                            </Button>
                        </div>
                    </Field>
                </form>
                {error && (
                    <Alert variant="destructive">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
                <DialogFooter>
                    {pending && <Spinner aria-label="Updating tags" role="status" className="self-center" />}
                    <DialogClose render={<Button variant="outline" disabled={pending} />}>Done</DialogClose>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
