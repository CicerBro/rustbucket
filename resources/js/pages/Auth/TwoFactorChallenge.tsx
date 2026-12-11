import { Form, Head, Link } from '@inertiajs/react';
import { useState } from 'react';

import { Brand } from '@/components/brand';
import { TwoFactorCodeField } from '@/components/two-factor-code-field';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FieldGroup } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';

export default function TwoFactorChallenge() {
    const [recovery, setRecovery] = useState(false);

    return (
        <div className="vault-grid flex min-h-dvh flex-col">
            <Head title="Two-factor authentication" />
            <main className="grid flex-1 place-items-center px-5 py-12">
                <div className="flex w-full max-w-md flex-col items-center gap-6">
                    <Brand />
                    <Card className="w-full gap-6 py-7">
                        <CardHeader>
                            <CardTitle role="heading" aria-level={1} className="text-3xl tracking-tight">
                                Two-factor authentication
                            </CardTitle>
                            <CardDescription>
                                {recovery
                                    ? 'Enter one of your saved recovery codes.'
                                    : 'Enter the six-digit code from your authenticator app.'}
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <Form
                                action="/two-factor-challenge"
                                method="post"
                                resetOnError={['code']}
                                resetOnSuccess={['code']}
                            >
                                {({ errors, processing, clearErrors }) => (
                                    <FieldGroup>
                                        <TwoFactorCodeField
                                            recovery={recovery}
                                            disabled={processing}
                                            error={errors.code}
                                        />
                                        <Button type="submit" size="lg" className="w-full" disabled={processing}>
                                            {processing && <Spinner data-icon="inline-start" />} Verify and sign in
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="link"
                                            className="self-center"
                                            disabled={processing}
                                            onClick={() => {
                                                clearErrors('code');
                                                setRecovery(!recovery);
                                            }}
                                        >
                                            {recovery ? 'Use an authenticator code' : 'Use a recovery code'}
                                        </Button>
                                    </FieldGroup>
                                )}
                            </Form>
                        </CardContent>
                    </Card>
                    <Link href="/login" className="text-sm text-muted-foreground hover:text-foreground hover:underline">
                        Back to sign in
                    </Link>
                </div>
            </main>
        </div>
    );
}
