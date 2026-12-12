import { CircleAlertIcon, Trash2Icon } from 'lucide-react';
import { useRef, useState } from 'react';

import { collections, errorMessage, type Collection } from '@/components/library/items';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogMedia,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { requestJson } from '@/lib/api';

export function DeleteItem({
    collection,
    id,
    name,
    close,
    onDeleted,
}: {
    collection: Collection;
    id: number;
    name: string;
    close: () => void;
    onDeleted: () => void;
}) {
    const cancel = useRef<HTMLButtonElement>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const { singular } = collections[collection];

    async function remove() {
        if (pending) return;
        setPending(true);
        setError('');
        try {
            await requestJson(`/library/${collection}/${id}`, { method: 'DELETE' });
            onDeleted();
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setPending(false);
        }
    }

    return (
        <AlertDialog
            open
            onOpenChange={(open) => {
                if (!open && !pending) close();
            }}
        >
            <AlertDialogContent initialFocus={cancel}>
                <AlertDialogHeader>
                    <AlertDialogMedia className="bg-destructive/10 text-destructive">
                        <Trash2Icon aria-hidden="true" />
                    </AlertDialogMedia>
                    <AlertDialogTitle>Delete this {singular}?</AlertDialogTitle>
                    <AlertDialogDescription className="wrap-anywhere">
                        {name} will be permanently deleted.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {error && (
                    <Alert variant="destructive" role="alert">
                        <CircleAlertIcon />
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel render={<Button ref={cancel} variant="outline" disabled={pending} />}>
                        Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction variant="destructive" disabled={pending} onClick={() => void remove()}>
                        {pending ? <Spinner data-icon="inline-start" /> : <Trash2Icon data-icon="inline-start" />}
                        Delete
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
