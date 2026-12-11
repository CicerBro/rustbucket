import {
    browserSupportsWebAuthn,
    startRegistration,
    type PublicKeyCredentialCreationOptionsJSON,
} from '@simplewebauthn/browser';
import { Copy, Fingerprint, KeyRound, Plus } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';

const passkeysPath = '/user/passkeys';
const apiKeysPath = '/user/api-keys';
const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

type Credential = { id: number; name: string; created_at: string };
type Passkey = Credential & { last_used_at: string | null };
type ApiKey = Credential & { expires_at: string };
type IssuedKey = { api_key: ApiKey; token: string };
type Section = 'passkeys' | 'keys';
type Operation = { section: Section; run: () => Promise<void> };
type Notice = { section: Section; message: string; failed?: boolean };

function useCredentialList<T extends Credential>(path: string) {
    const [items, setItems] = useState<T[] | undefined>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let active = true;
        requestJson<T[]>(path).then(
            (records) => {
                if (active) setItems(records);
            },
            () => {
                if (active) setFailed(true);
            },
        );
        return () => {
            active = false;
        };
    }, [path, attempt]);

    return {
        items,
        failed,
        retry: () => {
            setFailed(false);
            setAttempt((previous) => previous + 1);
        },
        add: (record: T) => setItems((previous) => [record, ...(previous ?? [])]),
        remove: (id: number) => setItems((previous) => previous?.filter((item) => item.id !== id)),
    };
}

function subscribeToBrowserSupport() {
    return () => {};
}

export function SecuritySettings({ passkeysEnabled }: { passkeysEnabled: boolean }) {
    const passkeys = useCredentialList<Passkey>(passkeysPath);
    const keys = useCredentialList<ApiKey>(apiKeysPath);
    const webAuthn = useSyncExternalStore(subscribeToBrowserSupport, browserSupportsWebAuthn, () => false);
    const [activeSection, setActiveSection] = useState<Section | null>(null);
    const busy = activeSection !== null;
    const [notice, setNotice] = useState<Notice | null>(null);
    const [confirmation, setConfirmation] = useState<Operation | null>(null);
    const [passwordError, setPasswordError] = useState<string>();
    const passwordInput = useRef<HTMLInputElement>(null);
    const [issued, setIssued] = useState<IssuedKey | null>(null);

    async function perform(operation: Operation, password?: string) {
        setActiveSection(operation.section);
        setNotice(null);
        setPasswordError(undefined);
        let confirming = password !== undefined;

        try {
            if (confirming) {
                await requestJson('/user/password-confirmation', { method: 'POST', body: { password } });
                confirming = false;
                setConfirmation(null);
            }
            await operation.run();
        } catch (error) {
            if (confirming) {
                setPasswordError(errorMessage(error, 'password'));
            } else if (password === undefined && error instanceof ApiError && error.status === 423) {
                setConfirmation(operation);
            } else {
                setNotice({ section: operation.section, message: errorMessage(error), failed: true });
            }
        } finally {
            setActiveSection(null);
        }
    }

    function registerPasskey(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const name = formText(new FormData(form), 'name').trim();

        void perform({
            section: 'passkeys',
            run: async () => {
                const options = await requestJson<{ publicKey: PublicKeyCredentialCreationOptionsJSON }>(
                    `${passkeysPath}/options`,
                    { method: 'POST' },
                );
                const credential = await startRegistration({ optionsJSON: options.publicKey });
                const passkey = await requestJson<Passkey>(passkeysPath, {
                    method: 'POST',
                    body: { name, credential },
                });
                passkeys.add(passkey);
                form.reset();
                setNotice({ section: 'passkeys', message: 'Passkey added.' });
            },
        });
    }

    function issueApiKey(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const name = formText(fields, 'name').trim();
        const expires_in_days = Number(formText(fields, 'expires_in_days'));

        void perform({
            section: 'keys',
            run: async () => {
                const record = await requestJson<IssuedKey>(apiKeysPath, {
                    method: 'POST',
                    body: { name, expires_in_days },
                });
                setIssued(record);
                keys.add(record.api_key);
                form.reset();
            },
        });
    }

    function revoke(record: Credential, section: Section) {
        const path = section === 'passkeys' ? passkeysPath : apiKeysPath;
        const list = section === 'passkeys' ? passkeys : keys;
        void perform({
            section,
            run: async () => {
                await requestJson(`${path}/${record.id}`, { method: 'DELETE' });
                list.remove(record.id);
                if (section === 'keys') setIssued((current) => (current?.api_key.id === record.id ? null : current));
                setNotice({ section, message: section === 'passkeys' ? 'Passkey removed.' : 'API key revoked.' });
            },
        });
    }

    return (
        <>
            <Card>
                <CardHeader>
                    <CardTitle role="heading" aria-level={2}>
                        Passkeys
                    </CardTitle>
                    <CardDescription>Sign in with a device, security key, or password manager.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                    <CredentialList
                        {...passkeys}
                        label="passkeys"
                        icon={<Fingerprint />}
                        details={(passkey) => (
                            <>
                                Added <DateLabel value={passkey.created_at} /> · Last used{' '}
                                {passkey.last_used_at ? <DateLabel value={passkey.last_used_at} /> : 'never'}
                            </>
                        )}
                        disabled={busy}
                        onRemove={(record) => revoke(record, 'passkeys')}
                    />
                    {notice?.section === 'passkeys' && <OperationNotice notice={notice} />}
                </CardContent>
                <CardFooter>
                    {passkeysEnabled && webAuthn ? (
                        <form className="w-full" onSubmit={registerPasskey}>
                            <FieldGroup className="gap-3">
                                <Field data-disabled={busy}>
                                    <FieldLabel htmlFor="passkey-name">Passkey name</FieldLabel>
                                    <Input
                                        id="passkey-name"
                                        name="name"
                                        placeholder="Personal laptop"
                                        required
                                        maxLength={100}
                                        disabled={busy}
                                    />
                                </Field>
                                <Button
                                    type="submit"
                                    className="self-start"
                                    disabled={busy || passkeys.items === undefined}
                                >
                                    {activeSection === 'passkeys' && !confirmation ? (
                                        <Spinner data-icon="inline-start" />
                                    ) : (
                                        <Plus data-icon="inline-start" />
                                    )}{' '}
                                    Add passkey
                                </Button>
                            </FieldGroup>
                        </form>
                    ) : (
                        <p className="text-sm text-muted-foreground">
                            {passkeysEnabled
                                ? 'This browser cannot create passkeys.'
                                : 'Passkey creation is unavailable on this origin.'}
                        </p>
                    )}
                </CardFooter>
            </Card>
            <Card>
                <CardHeader>
                    <CardTitle role="heading" aria-level={2}>
                        API keys
                    </CardTitle>
                    <CardDescription>Authorize scripts, desktop uploaders, and other API clients.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                    <CredentialList
                        {...keys}
                        label="API keys"
                        icon={<KeyRound />}
                        details={(key) => (
                            <>
                                Created <DateLabel value={key.created_at} /> · Expires{' '}
                                <DateLabel value={key.expires_at} />
                            </>
                        )}
                        disabled={busy}
                        onRemove={(record) => revoke(record, 'keys')}
                    />
                    {notice?.section === 'keys' && <OperationNotice notice={notice} />}
                    {issued && (
                        <IssuedToken key={issued.api_key.id} token={issued.token} onDismiss={() => setIssued(null)} />
                    )}
                </CardContent>
                <CardFooter>
                    <form className="w-full" onSubmit={issueApiKey}>
                        <FieldGroup className="gap-3">
                            <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
                                <Field data-disabled={busy}>
                                    <FieldLabel htmlFor="api-key-name">Key name</FieldLabel>
                                    <Input
                                        id="api-key-name"
                                        name="name"
                                        placeholder="ShareX"
                                        required
                                        maxLength={100}
                                        disabled={busy}
                                    />
                                </Field>
                                <Field data-disabled={busy}>
                                    <FieldLabel htmlFor="api-key-expiry">Expires in days</FieldLabel>
                                    <Input
                                        id="api-key-expiry"
                                        name="expires_in_days"
                                        type="number"
                                        min={1}
                                        max={365}
                                        defaultValue={90}
                                        required
                                        disabled={busy}
                                    />
                                </Field>
                            </div>
                            <Button
                                type="submit"
                                className="self-start"
                                disabled={busy || keys.items === undefined || issued !== null}
                            >
                                {activeSection === 'keys' && !confirmation ? (
                                    <Spinner data-icon="inline-start" />
                                ) : (
                                    <Plus data-icon="inline-start" />
                                )}{' '}
                                Create API key
                            </Button>
                        </FieldGroup>
                    </form>
                </CardFooter>
            </Card>
            <Dialog
                open={confirmation !== null}
                onOpenChange={(open) => {
                    if (!open && !busy) setConfirmation(null);
                }}
            >
                <DialogContent initialFocus={passwordInput} showCloseButton={false}>
                    <DialogHeader>
                        <DialogTitle>Confirm your password</DialogTitle>
                        <DialogDescription>
                            Enter your current password to continue changing your credentials.
                        </DialogDescription>
                    </DialogHeader>
                    <form
                        className="flex flex-col gap-4"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (!confirmation) return;
                            const password = formText(new FormData(event.currentTarget), 'password');
                            void perform(confirmation, password);
                        }}
                    >
                        <FieldGroup>
                            <Field data-invalid={Boolean(passwordError)} data-disabled={busy}>
                                <FieldLabel htmlFor="confirm-password">Current password</FieldLabel>
                                <Input
                                    ref={passwordInput}
                                    id="confirm-password"
                                    name="password"
                                    type="password"
                                    autoComplete="current-password"
                                    required
                                    disabled={busy}
                                    aria-invalid={Boolean(passwordError)}
                                    aria-describedby={passwordError ? 'confirm-password-error' : undefined}
                                />
                                {passwordError && <FieldError id="confirm-password-error">{passwordError}</FieldError>}
                            </Field>
                        </FieldGroup>
                        <DialogFooter>
                            <DialogClose render={<Button type="button" variant="outline" disabled={busy} />}>
                                Cancel
                            </DialogClose>
                            <Button type="submit" disabled={busy}>
                                {busy && <Spinner data-icon="inline-start" />} Confirm password
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}

function CredentialList<T extends Credential>({
    items,
    failed,
    retry,
    label,
    icon,
    details,
    disabled,
    onRemove,
}: {
    items: T[] | undefined;
    failed: boolean;
    retry: () => void;
    label: string;
    icon: ReactNode;
    details: (credential: T) => ReactNode;
    disabled: boolean;
    onRemove: (credential: T) => void;
}) {
    if (failed) {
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

    if (items.length === 0) {
        return (
            <Empty className="p-3 md:p-3">
                <EmptyHeader>
                    <EmptyTitle>No {label} yet</EmptyTitle>
                </EmptyHeader>
            </Empty>
        );
    }

    return (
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
                        disabled={disabled}
                        onRemove={() => onRemove(record)}
                    />
                </li>
            ))}
        </ul>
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

function IssuedToken({ token, onDismiss }: { token: string; onDismiss: () => void }) {
    const [copyStatus, setCopyStatus] = useState('');

    async function copy() {
        try {
            await navigator.clipboard.writeText(token);
            setCopyStatus('Copied.');
        } catch {
            setCopyStatus('Select and copy the key manually.');
        }
    }

    return (
        <Alert>
            <AlertTitle>Save your new API key</AlertTitle>
            <AlertDescription>This key is shown once.</AlertDescription>
            <div className="col-start-1 flex min-w-0 flex-col gap-3">
                <code className="select-all break-all font-mono">{token}</code>
                <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
                        <Copy data-icon="inline-start" /> Copy key
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
                        Done
                    </Button>
                </div>
                <p role="status" className="text-xs text-muted-foreground">
                    {copyStatus}
                </p>
            </div>
        </Alert>
    );
}

function OperationNotice({ notice }: { notice: Notice }) {
    if (notice.failed) {
        return (
            <Alert variant="destructive">
                <AlertDescription>{notice.message}</AlertDescription>
            </Alert>
        );
    }
    return (
        <p role="status" className="text-sm text-muted-foreground">
            {notice.message}
        </p>
    );
}

function DateLabel({ value }: { value: string }) {
    return <time dateTime={value}>{dates.format(new Date(value))}</time>;
}

function formText(fields: FormData, name: string) {
    const value = fields.get(name);
    return typeof value === 'string' ? value : '';
}

function errorMessage(error: unknown, field?: string) {
    if (error instanceof ApiError) {
        const violations = field ? error.fields[field] : Object.values(error.fields)[0];
        return violations?.[0] ?? error.message;
    }

    if (error instanceof Error) {
        if (
            error.name === 'NotAllowedError' ||
            error.name === 'AbortError' ||
            error.name === 'ERROR_CEREMONY_ABORTED'
        ) {
            return 'Passkey creation was canceled or timed out.';
        }
        if (error.name === 'InvalidStateError' || error.name === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') {
            return 'This authenticator already has a passkey for your account.';
        }
    }

    return 'The change could not be completed. Try again.';
}
