import { useId, useState, type FormEvent } from 'react';

import { errorMessage, tagsEndpoint, type FileItem, type Tag } from '@/components/library/items';
import { useManagerPage } from '@/components/library/manager-list';
import { mergeSelectedOptions, optionSearchPath } from '@/components/library/selector-options';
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
    close,
    onChanged,
}: {
    file: FileItem;
    close: () => void;
    onChanged: () => void;
}) {
    const fieldId = useId();
    const [assignments, setAssignments] = useState(
        () => new Map(file.tags.map((tag) => [tag.id, { tag, checked: true }])),
    );
    const [search, setSearch] = useState('');
    const [name, setName] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);
    const result = useManagerPage<Tag>(optionSearchPath(tagsEndpoint, search), revision, 180);
    const tags = mergeSelectedOptions(
        [...assignments.values()].map(({ tag }) => tag),
        result?.page?.data ?? [],
    );

    function keepAssignment(tag: Tag, checked: boolean) {
        setAssignments((current) => new Map(current).set(tag.id, { tag, checked }));
    }

    async function updateAssignment(tag: Tag, checked: boolean) {
        await requestJson(`${tagsEndpoint}/${tag.id}/files/${file.id}`, { method: checked ? 'PUT' : 'DELETE' });
        keepAssignment(tag, checked);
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
            const tag = await requestJson<Tag>(tagsEndpoint, { method: 'POST', body: { name: tagName } });
            keepAssignment(tag, false);
            setRevision((value) => value + 1);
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
                <Input
                    type="search"
                    aria-label="Search tags"
                    placeholder="Search tags"
                    value={search}
                    maxLength={255}
                    onChange={(event) => setSearch(event.target.value)}
                />
                <div role="status" className="text-sm text-muted-foreground empty:hidden">
                    {!result && 'Loading tags…'}
                    {result?.page?.data.length === 0 && 'No matching tags'}
                    {(result?.page?.last_page ?? 0) > 1 && 'Search to narrow the results.'}
                </div>
                {tags.length > 0 && (
                    <fieldset disabled={pending} className="flex max-h-56 flex-col gap-3 overflow-y-auto p-1">
                        <legend className="sr-only">Available and assigned tags</legend>
                        {tags.map((tag) => (
                            <Field key={tag.id} orientation="horizontal">
                                <Checkbox
                                    id={`${fieldId}-tag-${tag.id}`}
                                    className="cursor-pointer"
                                    checked={assignments.get(tag.id)?.checked ?? false}
                                    disabled={pending}
                                    onCheckedChange={(checked) => void changeTags(() => updateAssignment(tag, checked))}
                                />
                                <FieldLabel
                                    htmlFor={`${fieldId}-tag-${tag.id}`}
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
                        <FieldLabel htmlFor={`${fieldId}-name`}>New tag name</FieldLabel>
                        <div className="flex gap-2">
                            <Input
                                id={`${fieldId}-name`}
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
                {(error || result?.error) && (
                    <Alert variant="destructive" role="alert">
                        <AlertDescription>{error || result?.error}</AlertDescription>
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
