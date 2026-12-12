import { Form, Head } from '@inertiajs/react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

import { AuthCard } from '@/components/auth-card';
import { ButtonLink } from '@/components/button-link';
import { TwoFactorCodeField } from '@/components/two-factor-code-field';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';

export default function TwoFactorChallenge() {
    const [recovery, setRecovery] = useState(false);

    return (
        <>
            <Head title="Two-factor authentication" />
            <AuthCard
                title="Two-factor authentication"
                description={
                    recovery
                        ? 'Enter one of your saved recovery codes.'
                        : 'Enter the six-digit code from your authenticator app.'
                }
                footer={
                    <ButtonLink href="/login" variant="ghost">
                        <ArrowLeft data-icon="inline-start" /> Back to sign in
                    </ButtonLink>
                }
            >
                <Form action="/two-factor-challenge" method="post" resetOnError={['code']} resetOnSuccess={['code']}>
                    {({ errors, processing, clearErrors }) => (
                        <FieldGroup>
                            <TwoFactorCodeField recovery={recovery} disabled={processing} error={errors.code} />
                            <Button type="submit" size="lg" className="w-full" disabled={processing}>
                                {processing ? (
                                    <Spinner data-icon="inline-start" />
                                ) : (
                                    <ShieldCheck data-icon="inline-start" />
                                )}
                                Verify and sign in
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
            </AuthCard>
        </>
    );
}
