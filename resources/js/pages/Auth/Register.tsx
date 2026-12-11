import { Form, Head } from '@inertiajs/react';
import { useState } from 'react';

import { Brand } from '@/components/brand';
import { ButtonLink } from '@/components/button-link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';

export default function Register() {
    const [passwordVisible, setPasswordVisible] = useState(false);

    return (
        <main className="vault-grid grid min-h-dvh place-items-center px-5 py-12">
            <Head title="Create an account" />
            <Card className="w-full max-w-md gap-6 py-7">
                <CardHeader className="gap-4">
                    <Brand />
                    <h1 className="font-heading text-3xl font-semibold tracking-tight">Create an account</h1>
                </CardHeader>
                <CardContent>
                    <Form action="/register" method="post" resetOnSuccess={['password']}>
                        {({ errors, processing }) => (
                            <FieldGroup>
                                <Field data-invalid={Boolean(errors.name)}>
                                    <FieldLabel htmlFor="name">Name</FieldLabel>
                                    <Input
                                        id="name"
                                        name="name"
                                        autoComplete="name"
                                        maxLength={255}
                                        required
                                        aria-invalid={Boolean(errors.name)}
                                        aria-describedby={errors.name ? 'name-error' : undefined}
                                    />
                                    <FieldError id="name-error">{errors.name}</FieldError>
                                </Field>
                                <Field data-invalid={Boolean(errors.email)}>
                                    <FieldLabel htmlFor="email">Email</FieldLabel>
                                    <Input
                                        id="email"
                                        name="email"
                                        type="email"
                                        spellCheck={false}
                                        autoComplete="username"
                                        maxLength={254}
                                        required
                                        aria-invalid={Boolean(errors.email)}
                                        aria-describedby={errors.email ? 'email-error' : undefined}
                                    />
                                    <FieldError id="email-error">{errors.email}</FieldError>
                                </Field>
                                <Field data-invalid={Boolean(errors.password)}>
                                    <FieldLabel htmlFor="password">Password</FieldLabel>
                                    <div className="flex gap-2">
                                        <Input
                                            id="password"
                                            name="password"
                                            type={passwordVisible ? 'text' : 'password'}
                                            autoComplete="new-password"
                                            spellCheck={false}
                                            autoCapitalize="off"
                                            enterKeyHint="done"
                                            minLength={12}
                                            required
                                            aria-invalid={Boolean(errors.password)}
                                            aria-describedby={`password-help${errors.password ? ' password-error' : ''}`}
                                        />
                                        <Button
                                            type="button"
                                            variant="outline"
                                            aria-controls="password"
                                            onClick={() => setPasswordVisible((visible) => !visible)}
                                        >
                                            {passwordVisible ? 'Hide password' : 'Show password'}
                                        </Button>
                                    </div>
                                    <FieldDescription id="password-help">Use at least 12 characters.</FieldDescription>
                                    <FieldError id="password-error">{errors.password}</FieldError>
                                </Field>
                                <Button type="submit" size="lg" disabled={processing} className="w-full">
                                    {processing && <Spinner data-icon="inline-start" />}
                                    Create account
                                </Button>
                            </FieldGroup>
                        )}
                    </Form>
                </CardContent>
                <CardFooter className="justify-center">
                    <ButtonLink href="/login" variant="link">
                        Sign in
                    </ButtonLink>
                </CardFooter>
            </Card>
        </main>
    );
}
