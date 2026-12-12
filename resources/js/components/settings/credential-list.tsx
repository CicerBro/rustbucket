import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export type Credential = { id: number; name: string; created_at: string };
export type CredentialPage<T> = { data: T[]; next_cursor: string | null };

type PageRequest = { cursor: string | null };
type ListState<T> = { request: PageRequest; items?: T[]; nextCursor: string | null; failed: boolean };

export function useCredentialList<T extends Credential>(
    fetchPage: (cursor: string | null, signal: AbortSignal) => Promise<CredentialPage<T>>,
) {
    const [request, setRequest] = useState<PageRequest>({ cursor: null });
    const [state, setState] = useState<ListState<T>>();
    const loading = state?.request !== request;
    const nextCursor = state?.nextCursor ?? null;

    useEffect(() => {
        const { cursor } = request;
        const controller = new AbortController();
        fetchPage(cursor, controller.signal).then(
            (page) => {
                if (controller.signal.aborted) return;
                setState((previous) => ({
                    request,
                    items: cursor ? [...(previous?.items ?? []), ...page.data] : page.data,
                    nextCursor: page.next_cursor,
                    failed: false,
                }));
            },
            () => {
                if (controller.signal.aborted) return;
                setState((previous) => ({
                    request,
                    items: previous?.items,
                    nextCursor: previous?.nextCursor ?? null,
                    failed: true,
                }));
            },
        );
        return () => controller.abort();
    }, [fetchPage, request]);

    return {
        items: state?.items,
        failed: !loading && (state?.failed ?? false),
        retry: () => setRequest({ ...request }),
        loadingMore: loading && request.cursor !== null,
        loadMore: nextCursor === null ? undefined : () => setRequest({ cursor: nextCursor }),
        add: (record: T) =>
            setState((previous) => previous && { ...previous, items: [record, ...(previous.items ?? [])] }),
        remove: (id: number) =>
            setState(
                (previous) => previous && { ...previous, items: previous.items?.filter((item) => item.id !== id) },
            ),
    };
}

export function CredentialList<T extends Credential>({
    items,
    failed,
    retry,
    loadingMore,
    loadMore,
    label,
    icon,
    details,
    disabled,
    onRemove,
}: {
    items: T[] | undefined;
    failed: boolean;
    retry: () => void;
    loadingMore: boolean;
    loadMore: (() => void) | undefined;
    label: string;
    icon: ReactNode;
    details: (credential: T) => ReactNode;
    disabled: boolean;
    onRemove: (credential: T) => void;
}) {
    if (!items && failed) {
        return (
            <Alert variant="destructive">
                <AlertDescription className="flex flex-col items-start gap-2">
                    <span>Could not load {label}.</span>
                    <Button type="button" variant="outline" size="sm" onClick={retry}>
                        Try again
                    </Button>
                </AlertDescription>
            </Alert>
        );
    }

    if (!items) {
        return (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner /> Loading {label}…
            </p>
        );
    }

    if (items.length === 0 && !loadMore) {
        return (
            <Empty className="p-3 md:p-3">
                <EmptyHeader>
                    <EmptyTitle>No {label} yet</EmptyTitle>
                </EmptyHeader>
            </Empty>
        );
    }

    return (
        <>
            <ul className="divide-y">
                {items.map((record) => (
                    <li key={record.id} className="flex items-center gap-3 py-3">
                        <span aria-hidden="true" className="shrink-0 text-muted-foreground">
                            {icon}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <p className="break-words text-sm font-medium">{record.name}</p>
                            <p className="text-xs text-muted-foreground">{details(record)}</p>
                        </div>
                        <RevokeButton
                            credential={record}
                            isPasskey={label === 'passkeys'}
                            disabled={disabled || loadingMore}
                            onRemove={() => onRemove(record)}
                        />
                    </li>
                ))}
            </ul>
            {failed && (
                <Alert variant="destructive">
                    <AlertDescription>Could not load more {label}.</AlertDescription>
                </Alert>
            )}
            {loadMore && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    disabled={disabled || loadingMore}
                    onClick={failed ? retry : loadMore}
                >
                    {loadingMore && <Spinner data-icon="inline-start" />}
                    {failed ? 'Try again' : `Load more ${label}`}
                </Button>
            )}
        </>
    );
}

function RevokeButton({
    credential,
    isPasskey,
    disabled,
    onRemove,
}: {
    credential: Credential;
    isPasskey: boolean;
    disabled: boolean;
    onRemove: () => void;
}) {
    const [open, setOpen] = useState(false);
    const cancel = useRef<HTMLButtonElement>(null);
    const action = isPasskey ? 'Remove' : 'Revoke';
    const kind = isPasskey ? 'passkey' : 'API key';

    return (
        <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogTrigger
                disabled={disabled}
                render={
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={disabled}
                        aria-label={`${action} ${credential.name}`}
                    />
                }
            >
                {action}
            </AlertDialogTrigger>
            <AlertDialogContent initialFocus={cancel}>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {action} {kind}?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {isPasskey
                            ? `“${credential.name}” will no longer sign in to this account.`
                            : `Clients using “${credential.name}” will lose access immediately.`}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel ref={cancel}>Cancel</AlertDialogCancel>
                    <Button
                        type="button"
                        variant="destructive"
                        onClick={() => {
                            setOpen(false);
                            onRemove();
                        }}
                    >
                        {action} {kind}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

export function DateLabel({ value }: { value: string }) {
    return <time dateTime={value}>{dates.format(new Date(value))}</time>;
}
