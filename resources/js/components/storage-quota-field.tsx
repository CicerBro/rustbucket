import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formText } from '@/lib/form-data';

const quotaUnits = { MiB: 1024 ** 2, GiB: 1024 ** 3 };

function isQuotaUnit(unit: string): unit is keyof typeof quotaUnits {
    return unit === 'MiB' || unit === 'GiB';
}

export function readQuotaBytes(formData: FormData, previousBytes?: number | null): number | null {
    const amount = formText(formData, 'quota_bytes').trim();
    if (amount === '') return null;

    const unit = formText(formData, 'quota_unit');
    if (!isQuotaUnit(unit)) return Number.NaN;

    const bytes = Number(amount) * quotaUnits[unit];
    if (bytes === previousBytes) return previousBytes;
    const roundedBytes = Math.round(bytes);
    return bytes >= 0 && Number.isSafeInteger(roundedBytes) ? roundedBytes : Number.NaN;
}

export function StorageQuotaField({
    id,
    defaultBytes,
    description,
    error,
    disabled,
    label = 'Storage quota',
}: {
    id: string;
    defaultBytes: number | null;
    description: string;
    error?: string;
    disabled?: boolean;
    label?: string;
}) {
    const unit = defaultBytes !== null && defaultBytes >= quotaUnits.GiB ? 'GiB' : 'MiB';

    return (
        <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <div className="flex gap-2">
                <Input
                    id={id}
                    name="quota_bytes"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    defaultValue={defaultBytes === null ? '' : defaultBytes / quotaUnits[unit]}
                    disabled={disabled}
                    aria-invalid={Boolean(error)}
                    aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`}
                />
                <Select name="quota_unit" defaultValue={unit} disabled={disabled}>
                    <SelectTrigger aria-label="Storage quota unit" className="cursor-pointer">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectGroup>
                            <SelectItem value="MiB">MiB</SelectItem>
                            <SelectItem value="GiB">GiB</SelectItem>
                        </SelectGroup>
                    </SelectContent>
                </Select>
            </div>
            <FieldDescription id={`${id}-help`}>{description}</FieldDescription>
            <FieldError id={`${id}-error`}>{error}</FieldError>
        </Field>
    );
}
