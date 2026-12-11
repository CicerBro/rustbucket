import { useId } from 'react';

import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

export function TwoFactorCodeField({
    recovery = false,
    disabled,
    error,
}: {
    recovery?: boolean;
    disabled?: boolean;
    error?: string;
}) {
    const id = useId();
    const errorId = `${id}-error`;

    return (
        <Field data-invalid={Boolean(error)} data-disabled={disabled}>
            <FieldLabel htmlFor={id}>{recovery ? 'Recovery code' : 'Authentication code'}</FieldLabel>
            <Input
                key={recovery ? 'recovery' : 'authenticator'}
                id={id}
                name="code"
                type="text"
                inputMode={recovery ? 'text' : 'numeric'}
                autoComplete={recovery ? 'off' : 'one-time-code'}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                pattern={recovery ? undefined : '[0-9]{6}'}
                maxLength={recovery ? 128 : 6}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                required
                disabled={disabled}
            />
            {error && <FieldError id={errorId}>{error}</FieldError>}
        </Field>
    );
}
