import { Form, Head, router, usePage } from '@inertiajs/react';
import {
    browserSupportsWebAuthn,
    startAuthentication,
    type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { KeyRound, LogIn, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';

import { AuthCard } from '@/components/auth-card';
import { ButtonLink } from '@/components/button-link';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';
import type { AuthProps } from '@/lib/auth';

export default function Login({ passkeys_enabled: passkeysEnabled }: { passkeys_enabled: boolean }) {
    const { registration_open: registrationOpen } = usePage<AuthProps>().props;
    const [supportsPasskeys, setSupportsPasskeys] = useState(false);
    const [usingPasskey, setUsingPasskey] = useState(false);
    const [passkeyError, setPasskeyError] = useState('');
    const [remember, setRemember] = useState(true);

    useEffect(() => {
        setSupportsPasskeys(window.isSecureContext && browserSupportsWebAuthn());
    }, []);

    async function signInWithPasskey() {
        setUsingPasskey(true);
        setPasskeyError('');
        try {
            const { publicKey } = await requestJson<{ publicKey: PublicKeyCredentialRequestOptionsJSON }>(
                '/login/passkey/options',
                { method: 'POST' },
            );
            const credential = await startAuthentication({ optionsJSON: publicKey });
            await requestJson('/login/passkey', { method: 'POST', body: { credential, remember } });
            router.visit('/dashboard', { replace: true });
        } catch (error) {
            setPasskeyError(
                error instanceof ApiError
                    ? error.message
                    : 'Passkey sign-in did not finish. Try again or use your password.',
            );
        } finally {
            setUsingPasskey(false);
        }
    }

    return (
        <>
            <Head title="Sign in" />
            <AuthCard
                title="Sign in"
                description="Access your library."
                footer={
                    registrationOpen && (
                        <ButtonLink href="/register" variant="ghost">
                            <UserPlus data-icon="inline-start" /> Create an account
                        </ButtonLink>
                    )
                }
            >
                <Form
                    action="/login"
                    method="post"
                    transform={(data) => ({ ...data, remember })}
                    resetOnSuccess={['password']}
                >
                    {({ errors, processing }) => (
                        <FieldGroup>
                            <Field data-invalid={Boolean(errors.email)}>
                                <FieldLabel htmlFor="email">Email</FieldLabel>
                                <Input
                                    id="email"
                                    name="email"
                                    type="email"
                                    autoComplete="username"
                                    spellCheck={false}
                                    required
                                    aria-invalid={Boolean(errors.email)}
                                />
                                {errors.email && <FieldError>{errors.email}</FieldError>}
                            </Field>
                            <Field data-invalid={Boolean(errors.password)}>
                                <FieldLabel htmlFor="password">Password</FieldLabel>
                                <Input
                                    id="password"
                                    name="password"
                                    type="password"
                                    autoComplete="current-password"
                                    enterKeyHint="go"
                                    required
                                    aria-invalid={Boolean(errors.password)}
                                />
                                {errors.password && <FieldError>{errors.password}</FieldError>}
                            </Field>
                            <Field orientation="horizontal">
                                <Checkbox
                                    id="remember"
                                    checked={remember}
                                    onCheckedChange={setRemember}
                                    disabled={processing || usingPasskey}
                                />
                                <FieldLabel htmlFor="remember">Remember me</FieldLabel>
                            </Field>
                            <Button type="submit" size="lg" disabled={processing || usingPasskey} className="w-full">
                                {processing ? <Spinner data-icon="inline-start" /> : <LogIn data-icon="inline-start" />}
                                Sign in
                            </Button>
                            {passkeysEnabled && supportsPasskeys && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="lg"
                                    disabled={processing || usingPasskey}
                                    onClick={() => void signInWithPasskey()}
                                    className="w-full"
                                >
                                    {usingPasskey ? (
                                        <Spinner data-icon="inline-start" />
                                    ) : (
                                        <KeyRound data-icon="inline-start" />
                                    )}
                                    Sign in with a passkey
                                </Button>
                            )}
                            {passkeyError && (
                                <Alert variant="destructive">
                                    <AlertDescription>{passkeyError}</AlertDescription>
                                </Alert>
                            )}
                        </FieldGroup>
                    )}
                </Form>
            </AuthCard>
        </>
    );
}
