import { Form, Head } from '@inertiajs/react';
import { Eye, EyeOff, LogIn, UserPlus } from 'lucide-react';
import { useState } from 'react';

import { AuthCard } from '@/components/auth-card';
import { ButtonLink } from '@/components/button-link';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';

export default function Register() {
    const [passwordVisible, setPasswordVisible] = useState(false);

    return (
        <>
            <Head title="Create an account" />
            <AuthCard
                title="Create an account"
                footer={
                    <ButtonLink href="/login" variant="ghost">
                        <LogIn data-icon="inline-start" /> Sign in
                    </ButtonLink>
                }
            >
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
                                <InputGroup>
                                    <InputGroupInput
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
                                    <InputGroupAddon align="inline-end">
                                        <InputGroupButton
                                            type="button"
                                            size="icon-xs"
                                            aria-controls="password"
                                            aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                                            title={passwordVisible ? 'Hide password' : 'Show password'}
                                            onClick={() => setPasswordVisible((visible) => !visible)}
                                        >
                                            {passwordVisible ? <EyeOff /> : <Eye />}
                                        </InputGroupButton>
                                    </InputGroupAddon>
                                </InputGroup>
                                <FieldDescription id="password-help">Use at least 12 characters.</FieldDescription>
                                <FieldError id="password-error">{errors.password}</FieldError>
                            </Field>
                            <Button type="submit" size="lg" disabled={processing} className="w-full">
                                {processing ? (
                                    <Spinner data-icon="inline-start" />
                                ) : (
                                    <UserPlus data-icon="inline-start" />
                                )}
                                Create account
                            </Button>
                        </FieldGroup>
                    )}
                </Form>
            </AuthCard>
        </>
    );
}
