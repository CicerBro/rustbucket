import { Form, Head, Link, router, usePage } from '@inertiajs/react';
import {
    browserSupportsWebAuthn,
    startAuthentication,
    type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Brand } from '@/components/brand';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
            await requestJson('/login/passkey', { method: 'POST', body: { credential } });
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
        <div className="vault-grid flex min-h-dvh flex-col">
            <Head title="Sign in" />
            <main className="grid flex-1 place-items-center px-5 py-12">
                <div className="flex w-full max-w-md flex-col items-center gap-6">
                    <Brand />
                    <Card className="w-full max-w-md gap-6 py-7">
                        <CardHeader>
                            <CardTitle role="heading" aria-level={1} className="text-3xl tracking-tight">
                                Sign in
                            </CardTitle>
                            <CardDescription>Access your library.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <Form action="/login" method="post" resetOnSuccess={['password']}>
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
                                        <Button
                                            type="submit"
                                            size="lg"
                                            disabled={processing || usingPasskey}
                                            className="w-full"
                                        >
                                            {processing && <Spinner data-icon="inline-start" />} Sign in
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
                        </CardContent>
                    </Card>
                    {registrationOpen && (
                        <Link
                            href="/register"
                            className="text-sm text-muted-foreground hover:text-foreground hover:underline"
                        >
                            Create an account
                        </Link>
                    )}
                </div>
            </main>
        </div>
    );
}
