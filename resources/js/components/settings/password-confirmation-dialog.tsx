import { useId, useRef, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';
import { formText } from '@/lib/form-data';

export function PasswordConfirmationDialog({
    description,
    onClose,
    onConfirmed,
}: {
    description: string;
    onClose: () => void;
    onConfirmed: () => void;
}) {
    const id = useId();
    const passwordInput = useRef<HTMLInputElement>(null);
    const [passwordError, setPasswordError] = useState<string>();
    const [busy, setBusy] = useState(false);

    async function confirm(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy) return;

        const password = formText(new FormData(event.currentTarget), 'password');
        setBusy(true);
        setPasswordError(undefined);
        try {
            await requestJson('/user/password-confirmation', { method: 'POST', body: { password } });
            onConfirmed();
        } catch (error) {
            setPasswordError(
                error instanceof ApiError
                    ? (error.fields.password?.[0] ?? error.message)
                    : 'Could not confirm your password. Try again.',
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open && !busy) onClose();
            }}
        >
            <DialogContent initialFocus={passwordInput} showCloseButton={false}>
                <DialogHeader>
                    <DialogTitle>Confirm your password</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>
                <form
                    action="/user/password-confirmation"
                    method="post"
                    aria-label="Confirm your password"
                    className="flex flex-col gap-4"
                    onSubmit={(event) => void confirm(event)}
                >
                    <FieldGroup>
                        <Field data-invalid={Boolean(passwordError)} data-disabled={busy}>
                            <FieldLabel htmlFor={id}>Current password</FieldLabel>
                            <Input
                                ref={passwordInput}
                                id={id}
                                name="password"
                                type="password"
                                autoComplete="current-password"
                                required
                                disabled={busy}
                                aria-invalid={Boolean(passwordError)}
                                aria-describedby={passwordError ? `${id}-error` : undefined}
                            />
                            {passwordError && <FieldError id={`${id}-error`}>{passwordError}</FieldError>}
                        </Field>
                    </FieldGroup>
                    <DialogFooter>
                        <DialogClose render={<Button type="button" variant="outline" disabled={busy} />}>
                            Cancel
                        </DialogClose>
                        <Button type="submit" disabled={busy}>
                            {busy && <Spinner data-icon="inline-start" />} Confirm password
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
