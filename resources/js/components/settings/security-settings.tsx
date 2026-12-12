import {
    browserSupportsWebAuthn,
    startRegistration,
    type PublicKeyCredentialCreationOptionsJSON,
} from '@simplewebauthn/browser';
import { Copy, Fingerprint, KeyRound, Plus } from 'lucide-react';
import { useState, useSyncExternalStore, type FormEvent } from 'react';

import {
    CredentialList,
    DateLabel,
    useCredentialList,
    type Credential,
    type CredentialPage,
} from '@/components/settings/credential-list';
import { PasswordConfirmationDialog } from '@/components/settings/password-confirmation-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';
import { formText } from '@/lib/form-data';
import { notifyCopied } from '@/lib/toast';

const passkeysPath = '/user/passkeys';
const apiKeysPath = '/user/api-keys';

type Passkey = Credential & { last_used_at: string | null };
type ApiKey = Credential & { expires_at: string };
type IssuedKey = { api_key: ApiKey; token: string };
type Section = 'passkeys' | 'keys';
type Operation = { section: Section; run: () => Promise<void> };
type Notice = { section: Section; message: string; failed?: boolean };

async function fetchPasskeys(_cursor: string | null, signal: AbortSignal): Promise<CredentialPage<Passkey>> {
    return { data: await requestJson<Passkey[]>(passkeysPath, { signal }), next_cursor: null };
}

function fetchApiKeys(cursor: string | null, signal: AbortSignal) {
    const params = new URLSearchParams({ paginated: '1' });
    if (cursor) params.set('cursor', cursor);
    return requestJson<CredentialPage<ApiKey>>(`${apiKeysPath}?${params}`, { signal });
}

function subscribeToBrowserSupport() {
    return () => {};
}

export function SecuritySettings({ passkeysEnabled }: { passkeysEnabled: boolean }) {
    const passkeys = useCredentialList(fetchPasskeys);
    const keys = useCredentialList(fetchApiKeys);
    const webAuthn = useSyncExternalStore(subscribeToBrowserSupport, browserSupportsWebAuthn, () => false);
    const [activeSection, setActiveSection] = useState<Section | null>(null);
    const busy = activeSection !== null;
    const [notice, setNotice] = useState<Notice | null>(null);
    const [confirmation, setConfirmation] = useState<Operation | null>(null);
    const [issued, setIssued] = useState<IssuedKey | null>(null);

    async function perform(operation: Operation, allowConfirmation = true) {
        setActiveSection(operation.section);
        setNotice(null);

        try {
            await operation.run();
        } catch (error) {
            if (allowConfirmation && error instanceof ApiError && error.status === 423) {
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
                                disabled={busy || keys.loadingMore || keys.items === undefined || issued !== null}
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
            {confirmation && (
                <PasswordConfirmationDialog
                    description="Enter your current password to continue changing your credentials."
                    onClose={() => setConfirmation(null)}
                    onConfirmed={() => {
                        setConfirmation(null);
                        void perform(confirmation, false);
                    }}
                />
            )}
        </>
    );
}

function IssuedToken({ token, onDismiss }: { token: string; onDismiss: () => void }) {
    const [copyStatus, setCopyStatus] = useState('');

    async function copy() {
        try {
            await navigator.clipboard.writeText(token);
            notifyCopied();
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

function errorMessage(error: unknown) {
    if (error instanceof ApiError) {
        const violations = Object.values(error.fields)[0];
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
