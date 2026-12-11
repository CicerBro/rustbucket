import { PencilIcon, UserPlusIcon } from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';
import { formText } from '@/lib/form-data';

export type AdminAccount = {
    id: number;
    name: string;
    email: string;
    is_admin: boolean;
    quota_bytes: number | null;
};

type AccountField = 'name' | 'email' | 'password' | 'quota_bytes';
type FieldErrors = Partial<Record<AccountField, string>>;
const fields: AccountField[] = ['name', 'email', 'password', 'quota_bytes'];

export function UserEditor({
    account,
    onSaved,
}: {
    account?: AdminAccount;
    onSaved: (account: AdminAccount, created: boolean) => void;
}) {
    const formId = useId();
    const nameRef = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving) return;

        const form = event.currentTarget;
        const formData = new FormData(form);
        const name = formText(formData, 'name').trim();
        const quota = formText(formData, 'quota_bytes').trim();
        const previousQuota = account?.quota_bytes?.toString() ?? '';

        setError('');
        setFieldErrors({});

        const quotaBytes = quota === '' ? null : Number(quota);
        if (quota !== previousQuota && quotaBytes !== null && (!Number.isSafeInteger(quotaBytes) || quotaBytes < 0)) {
            setFieldErrors({ quota_bytes: 'Enter a whole number of bytes between 0 and 9,007,199,254,740,991.' });
            const control = form.elements.namedItem('quota_bytes');
            if (control instanceof HTMLElement) control.focus();
            return;
        }

        setSaving(true);
        try {
            const body = account
                ? { name, ...(quota !== previousQuota && { quota_bytes: quotaBytes }) }
                : {
                      name,
                      email: formText(formData, 'email').trim(),
                      password: formText(formData, 'password'),
                      quota_bytes: quotaBytes,
                  };
            const saved = await requestJson<AdminAccount>(account ? `/admin/users/${account.id}` : '/admin/users', {
                method: account ? 'PATCH' : 'POST',
                body,
            });
            setOpen(false);
            onSaved(saved, !account);
        } catch (failure) {
            const nextErrors: FieldErrors = {};
            if (failure instanceof ApiError) {
                for (const field of fields) {
                    const messages = failure.fields[field];
                    if (messages?.length) nextErrors[field] = messages.join(' ');
                }
            }
            const firstInvalid = fields.find((field) => nextErrors[field]);
            if (firstInvalid) {
                setFieldErrors(nextErrors);
                const control = form.elements.namedItem(firstInvalid);
                if (control instanceof HTMLElement) requestAnimationFrame(() => control.focus());
            } else {
                setError(failure instanceof ApiError ? failure.message : 'The account could not be saved.');
            }
        } finally {
            setSaving(false);
        }
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (saving) return;
                setOpen(next);
                if (next) {
                    setError('');
                    setFieldErrors({});
                }
            }}
        >
            {account ? (
                <DialogTrigger
                    render={<Button type="button" variant="outline" size="sm" />}
                    aria-label={`Edit ${account.name}`}
                >
                    <PencilIcon data-icon="inline-start" />
                    Edit
                </DialogTrigger>
            ) : (
                <DialogTrigger render={<Button type="button" />}>
                    <UserPlusIcon data-icon="inline-start" />
                    Add user
                </DialogTrigger>
            )}
            <DialogContent
                className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain sm:max-w-md"
                initialFocus={nameRef}
                showCloseButton={!saving}
            >
                <DialogHeader>
                    <DialogTitle id={`${formId}-title`}>{account ? 'Edit account' : 'Add user'}</DialogTitle>
                    <DialogDescription className="break-all">
                        {account ? account.email : 'Create a user account for this Rustbucket instance.'}
                    </DialogDescription>
                </DialogHeader>
                <form
                    action={account ? `/admin/users/${account.id}` : '/admin/users'}
                    method="post"
                    aria-labelledby={`${formId}-title`}
                    onSubmit={save}
                    className="flex flex-col gap-5"
                >
                    {account && <input type="hidden" name="_method" value="PATCH" />}
                    {error && (
                        <Alert variant="destructive">
                            <AlertDescription>{error}</AlertDescription>
                        </Alert>
                    )}
                    <FieldGroup>
                        <Field data-invalid={Boolean(fieldErrors.name)}>
                            <FieldLabel htmlFor={`${formId}-name`}>Name</FieldLabel>
                            <Input
                                id={`${formId}-name`}
                                name="name"
                                ref={nameRef}
                                required
                                maxLength={255}
                                defaultValue={account?.name}
                                autoComplete="section-managed-account name"
                                disabled={saving}
                                aria-invalid={Boolean(fieldErrors.name)}
                                aria-describedby={fieldErrors.name ? `${formId}-name-error` : undefined}
                            />
                            <FieldError id={`${formId}-name-error`}>{fieldErrors.name}</FieldError>
                        </Field>
                        {!account && (
                            <>
                                <Field data-invalid={Boolean(fieldErrors.email)}>
                                    <FieldLabel htmlFor={`${formId}-email`}>Email</FieldLabel>
                                    <Input
                                        id={`${formId}-email`}
                                        name="email"
                                        type="email"
                                        required
                                        maxLength={254}
                                        autoComplete="section-managed-account email"
                                        disabled={saving}
                                        aria-invalid={Boolean(fieldErrors.email)}
                                        aria-describedby={fieldErrors.email ? `${formId}-email-error` : undefined}
                                    />
                                    <FieldError id={`${formId}-email-error`}>{fieldErrors.email}</FieldError>
                                </Field>
                                <Field data-invalid={Boolean(fieldErrors.password)}>
                                    <FieldLabel htmlFor={`${formId}-password`}>Initial password</FieldLabel>
                                    <Input
                                        id={`${formId}-password`}
                                        name="password"
                                        type="password"
                                        autoComplete="new-password"
                                        minLength={12}
                                        required
                                        disabled={saving}
                                        aria-invalid={Boolean(fieldErrors.password)}
                                        aria-describedby={`${formId}-password-help${fieldErrors.password ? ` ${formId}-password-error` : ''}`}
                                    />
                                    <FieldDescription id={`${formId}-password-help`}>
                                        Use at least 12 characters.
                                    </FieldDescription>
                                    <FieldError id={`${formId}-password-error`}>{fieldErrors.password}</FieldError>
                                </Field>
                            </>
                        )}
                        <Field data-invalid={Boolean(fieldErrors.quota_bytes)}>
                            <FieldLabel htmlFor={`${formId}-quota`}>Storage quota (bytes)</FieldLabel>
                            <Input
                                id={`${formId}-quota`}
                                name="quota_bytes"
                                inputMode="numeric"
                                pattern="[0-9]+"
                                defaultValue={account?.quota_bytes ?? ''}
                                disabled={saving}
                                aria-invalid={Boolean(fieldErrors.quota_bytes)}
                                aria-describedby={`${formId}-quota-help${fieldErrors.quota_bytes ? ` ${formId}-quota-error` : ''}`}
                            />
                            <FieldDescription id={`${formId}-quota-help`}>
                                Leave blank to use the instance default.
                            </FieldDescription>
                            <FieldError id={`${formId}-quota-error`}>{fieldErrors.quota_bytes}</FieldError>
                        </Field>
                    </FieldGroup>
                    <DialogFooter>
                        <DialogClose render={<Button type="button" variant="outline" disabled={saving} />}>
                            Cancel
                        </DialogClose>
                        <Button type="submit" disabled={saving}>
                            {saving && <Spinner data-icon="inline-start" />}
                            {account ? 'Save changes' : 'Create account'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
