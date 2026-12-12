import { Copy, RotateCcw, Shield, ShieldCheck, ShieldOff } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState, type FormEvent } from 'react';

import { PasswordConfirmationDialog } from '@/components/settings/password-confirmation-dialog';
import { TwoFactorCodeField } from '@/components/two-factor-code-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FieldGroup } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';
import { formText } from '@/lib/form-data';
import { notifyCopied } from '@/lib/toast';

const authenticationPath = '/user/two-factor-authentication';
const confirmPath = '/user/confirmed-two-factor-authentication';
const recoveryPath = '/user/two-factor-recovery-codes';

type Status = { enabled: boolean; recovery_codes_remaining: number };
type Setup = { secret: string; provisioning_url: string };
type Recovery = { recovery_codes: string[] };
type Operation = () => Promise<void>;
type VerificationAction = 'confirm' | 'regenerate' | 'disable';
type Panel =
    | { kind: 'setup'; setup: Setup }
    | { kind: 'recovery'; codes: string[] }
    | { kind: 'regenerate' | 'disable' };

export function TwoFactorSettings() {
    const [status, setStatus] = useState<Status>();
    const [loadingFailed, setLoadingFailed] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [panel, setPanel] = useState<Panel | null>(null);
    const [confirmation, setConfirmation] = useState<Operation | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();
    const [codeError, setCodeError] = useState<string>();
    const [notice, setNotice] = useState('');

    useEffect(() => {
        let current = true;
        void requestJson<Status>(authenticationPath).then(
            (result) => {
                if (current) setStatus(result);
            },
            () => {
                if (current) setLoadingFailed(true);
            },
        );
        return () => {
            current = false;
        };
    }, [loadAttempt]);

    function showPanel(next: Panel | null) {
        setPanel(next);
        setError(undefined);
        setCodeError(undefined);
        setNotice('');
    }

    async function perform(operation: Operation, canConfirm = true) {
        setBusy(true);
        setError(undefined);
        setCodeError(undefined);
        setNotice('');
        try {
            await operation();
        } catch (failure) {
            if (canConfirm && failure instanceof ApiError && failure.status === 423) {
                setConfirmation(() => operation);
            } else if (failure instanceof ApiError && failure.fields.code?.[0]) {
                setCodeError(failure.fields.code[0]);
            } else {
                setError(
                    failure instanceof ApiError
                        ? failure.message
                        : 'Could not change your two-factor settings. Try again.',
                );
            }
        } finally {
            setBusy(false);
        }
    }

    async function copy(value: string) {
        try {
            await navigator.clipboard.writeText(value);
            notifyCopied();
        } catch {
            setError('Could not copy. Select the text and copy it manually.');
        }
    }

    function start() {
        void perform(async () => {
            const setup = await requestJson<Setup>(authenticationPath, { method: 'POST' });
            showPanel({ kind: 'setup', setup });
        });
    }

    function verify(event: FormEvent<HTMLFormElement>, action: VerificationAction) {
        event.preventDefault();
        if (busy) return;

        const code = formText(new FormData(event.currentTarget), 'code').trim();
        void perform(async () => {
            if (action === 'disable') {
                await requestJson(authenticationPath, { method: 'DELETE', body: { code } });
                setStatus({ enabled: false, recovery_codes_remaining: 0 });
                showPanel(null);
                setNotice('Two-factor authentication turned off.');
                return;
            }

            const { recovery_codes } = await requestJson<Recovery>(action === 'confirm' ? confirmPath : recoveryPath, {
                method: 'POST',
                body: { code },
            });
            setStatus({ enabled: true, recovery_codes_remaining: recovery_codes.length });
            showPanel({ kind: 'recovery', codes: recovery_codes });
        });
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                    Two-factor authentication
                </CardTitle>
                <CardDescription>
                    Require a code from an authenticator app when signing in with a password.
                </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                {loadingFailed ? (
                    <Alert variant="destructive">
                        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                            Could not load two-factor settings.
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    setLoadingFailed(false);
                                    setLoadAttempt((attempt) => attempt + 1);
                                }}
                            >
                                Retry
                            </Button>
                        </AlertDescription>
                    </Alert>
                ) : !status ? (
                    <p role="status" className="flex items-center gap-2 text-muted-foreground">
                        <Spinner aria-hidden="true" /> Loading two-factor settings
                    </p>
                ) : !panel ? (
                    <>
                        <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={status.enabled ? 'default' : 'outline'}>
                                {status.enabled ? (
                                    <ShieldCheck data-icon="inline-start" />
                                ) : (
                                    <Shield data-icon="inline-start" />
                                )}
                                {status.enabled ? 'Enabled' : 'Disabled'}
                            </Badge>
                            {status.enabled && (
                                <span className="text-muted-foreground">
                                    {status.recovery_codes_remaining}{' '}
                                    {status.recovery_codes_remaining === 1 ? 'recovery code' : 'recovery codes'} left
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {status.enabled ? (
                                <>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() => showPanel({ kind: 'regenerate' })}
                                    >
                                        <RotateCcw data-icon="inline-start" /> Generate new recovery codes
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="destructive"
                                        disabled={busy}
                                        onClick={() => showPanel({ kind: 'disable' })}
                                    >
                                        <ShieldOff data-icon="inline-start" /> Turn off
                                    </Button>
                                </>
                            ) : (
                                <Button type="button" disabled={busy} onClick={start}>
                                    {busy ? (
                                        <Spinner data-icon="inline-start" />
                                    ) : (
                                        <ShieldCheck data-icon="inline-start" />
                                    )}
                                    Set up authenticator
                                </Button>
                            )}
                        </div>
                    </>
                ) : panel.kind === 'recovery' ? (
                    <>
                        <div className="flex flex-col gap-1">
                            <h3 className="font-medium">Save your recovery codes</h3>
                            <p className="text-muted-foreground">
                                Store these somewhere safe. Each code works once and is shown only here.
                            </p>
                        </div>
                        <ul aria-label="Recovery codes" className="grid gap-2 font-mono sm:grid-cols-2">
                            {panel.codes.map((code) => (
                                <li key={code} className="rounded-md border px-3 py-2 wrap-anywhere select-all">
                                    {code}
                                </li>
                            ))}
                        </ul>
                        <div className="flex flex-wrap gap-2">
                            <Button type="button" variant="outline" onClick={() => void copy(panel.codes.join('\n'))}>
                                <Copy data-icon="inline-start" /> Copy recovery codes
                            </Button>
                            <Button type="button" onClick={() => showPanel(null)}>
                                Done
                            </Button>
                        </div>
                    </>
                ) : (
                    <>
                        {panel.kind === 'setup' && (
                            <>
                                <p className="text-muted-foreground">
                                    Scan this QR code with your authenticator app, or enter the setup key manually.
                                </p>
                                <QRCodeSVG
                                    className="max-w-full rounded-md"
                                    value={panel.setup.provisioning_url}
                                    title="Authenticator setup QR code"
                                    size={180}
                                    marginSize={4}
                                />
                                <div className="flex flex-wrap items-center gap-2">
                                    <code aria-label="Setup key" className="font-mono wrap-anywhere select-all">
                                        {panel.setup.secret}
                                    </code>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        type="button"
                                        onClick={() => void copy(panel.setup.secret)}
                                    >
                                        <Copy data-icon="inline-start" /> Copy setup key
                                    </Button>
                                </div>
                            </>
                        )}
                        <VerificationForm
                            key={panel.kind}
                            action={panel.kind === 'setup' ? 'confirm' : panel.kind}
                            busy={busy || confirmation !== null}
                            error={codeError}
                            onSubmit={verify}
                            onCancel={() => showPanel(null)}
                            onSwitchCode={() => setCodeError(undefined)}
                        />
                    </>
                )}
                {notice && (
                    <Alert role="status">
                        <AlertDescription>{notice}</AlertDescription>
                    </Alert>
                )}
                {error && (
                    <Alert variant="destructive">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
            </CardContent>
            {confirmation && (
                <PasswordConfirmationDialog
                    description="Enter your current password to continue changing two-factor settings."
                    onClose={() => setConfirmation(null)}
                    onConfirmed={() => {
                        setConfirmation(null);
                        void perform(confirmation, false);
                    }}
                />
            )}
        </Card>
    );
}

function VerificationForm({
    action,
    busy,
    error,
    onSubmit,
    onCancel,
    onSwitchCode,
}: {
    action: VerificationAction;
    busy: boolean;
    error?: string;
    onSubmit: (event: FormEvent<HTMLFormElement>, action: VerificationAction) => void;
    onCancel: () => void;
    onSwitchCode: () => void;
}) {
    const [recovery, setRecovery] = useState(false);
    const label = {
        confirm: 'Verify and enable',
        regenerate: 'Generate new codes',
        disable: 'Turn off two-factor authentication',
    }[action];

    return (
        <form method="post" className="max-w-md" onSubmit={(event) => onSubmit(event, action)}>
            <FieldGroup className="gap-3">
                {action === 'regenerate' && (
                    <p className="text-sm text-muted-foreground">Generating new codes invalidates your saved codes.</p>
                )}
                <TwoFactorCodeField recovery={recovery} disabled={busy} error={error} />
                {action !== 'confirm' && (
                    <Button
                        variant="link"
                        type="button"
                        className="self-start px-0"
                        disabled={busy}
                        onClick={() => {
                            onSwitchCode();
                            setRecovery(!recovery);
                        }}
                    >
                        {recovery ? 'Use an authenticator code' : 'Use a recovery code'}
                    </Button>
                )}
                <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant={action === 'disable' ? 'destructive' : 'default'} disabled={busy}>
                        {busy && <Spinner data-icon="inline-start" />} {label}
                    </Button>
                    <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
                        Cancel
                    </Button>
                </div>
            </FieldGroup>
        </form>
    );
}
