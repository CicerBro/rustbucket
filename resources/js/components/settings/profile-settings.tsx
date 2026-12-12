import { router } from '@inertiajs/react';
import { SaveIcon } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';

import { PasswordConfirmationDialog } from '@/components/settings/password-confirmation-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';
import type { User } from '@/lib/auth';

type Profile = Pick<User, 'name' | 'email'>;

export function ProfileSettings({ user }: { user: User }) {
    const id = useId();
    const [profile, setProfile] = useState<Profile>({ name: user.name, email: user.email });
    const [draft, setDraft] = useState(profile);
    const [error, setError] = useState<string>();
    const [fields, setFields] = useState<Record<string, string[]>>({});
    const [confirmation, setConfirmation] = useState<Partial<Profile> | null>(null);
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(false);
    const name = draft.name.trim();
    const email = draft.email.trim().toLowerCase();
    const changed = name !== profile.name || email !== profile.email;

    function edit(field: keyof Profile, value: string) {
        setDraft((previous) => ({ ...previous, [field]: value }));
        setFields((previous) => ({ ...previous, [field]: [] }));
        setSaved(false);
    }

    async function save(changes: Partial<Profile>, allowConfirmation = true) {
        setBusy(true);
        setSaved(false);
        setError(undefined);
        setFields({});
        try {
            const updated = await requestJson<Profile>('/user', { method: 'PATCH', body: changes });
            const next = { name: updated.name, email: updated.email };
            setProfile(next);
            setDraft(next);
            setSaved(true);
            router.reload({ only: ['auth'] });
        } catch (failure) {
            if (allowConfirmation && failure instanceof ApiError && failure.status === 423) {
                setConfirmation(changes);
            } else if (failure instanceof ApiError) {
                setFields(failure.fields);
                if (!failure.fields.name?.length && !failure.fields.email?.length) setError(failure.message);
            } else {
                setError('Could not save your profile. Try again.');
            }
        } finally {
            setBusy(false);
        }
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!changed || busy) return;

        const changes: Partial<Profile> = {};
        if (name !== profile.name) changes.name = name;
        if (email !== profile.email) changes.email = email;
        void save(changes);
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle role="heading" aria-level={2} id={`${id}-heading`}>
                    Profile
                </CardTitle>
            </CardHeader>
            <CardContent>
                <form action="/user" method="post" aria-labelledby={`${id}-heading`} onSubmit={submit}>
                    <FieldGroup className="@container gap-4">
                        <div className="grid gap-4 @md:grid-cols-2">
                            <Field data-invalid={Boolean(fields.name?.length)} data-disabled={busy}>
                                <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
                                <Input
                                    id={`${id}-name`}
                                    name="name"
                                    autoComplete="name"
                                    value={draft.name}
                                    onChange={(event) => edit('name', event.target.value)}
                                    aria-invalid={Boolean(fields.name?.length)}
                                    aria-describedby={fields.name?.length ? `${id}-name-error` : undefined}
                                    disabled={busy}
                                    maxLength={255}
                                    required
                                />
                                {fields.name?.length ? (
                                    <FieldError id={`${id}-name-error`}>{fields.name[0]}</FieldError>
                                ) : null}
                            </Field>
                            <Field data-invalid={Boolean(fields.email?.length)} data-disabled={busy}>
                                <FieldLabel htmlFor={`${id}-email`}>Email address</FieldLabel>
                                <Input
                                    id={`${id}-email`}
                                    name="email"
                                    type="email"
                                    autoComplete="email"
                                    value={draft.email}
                                    onChange={(event) => edit('email', event.target.value)}
                                    aria-invalid={Boolean(fields.email?.length)}
                                    aria-describedby={fields.email?.length ? `${id}-email-error` : undefined}
                                    disabled={busy}
                                    maxLength={254}
                                    required
                                />
                                {fields.email?.length ? (
                                    <FieldError id={`${id}-email-error`}>{fields.email[0]}</FieldError>
                                ) : null}
                            </Field>
                        </div>
                        {error && (
                            <Alert variant="destructive">
                                <AlertDescription>{error}</AlertDescription>
                            </Alert>
                        )}
                        <div className="flex flex-wrap items-center gap-3">
                            <Button type="submit" disabled={!changed || busy || confirmation !== null}>
                                {busy ? <Spinner data-icon="inline-start" /> : <SaveIcon data-icon="inline-start" />}
                                Save changes
                            </Button>
                            <p role="status" className="text-sm text-muted-foreground">
                                {saved ? 'Profile updated.' : ''}
                            </p>
                        </div>
                    </FieldGroup>
                </form>
            </CardContent>
            {confirmation && (
                <PasswordConfirmationDialog
                    description="Enter your current password to save this email address."
                    onClose={() => setConfirmation(null)}
                    onConfirmed={() => {
                        setConfirmation(null);
                        void save(confirmation, false);
                    }}
                />
            )}
        </Card>
    );
}
