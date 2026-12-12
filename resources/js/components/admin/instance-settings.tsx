import { router } from '@inertiajs/react';
import { type FormEvent, useState } from 'react';

import { StorageQuotaField, readQuotaBytes } from '@/components/storage-quota-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError, requestJson } from '@/lib/api';
import { formText } from '@/lib/form-data';

export type InstanceSettings = {
    display_name: string;
    registration_open: boolean;
    guest_uploads_enabled: boolean;
    default_quota_bytes: number | null;
    thumbnails_enabled: boolean;
    folder_zip_enabled: boolean;
    logo_url: string | null;
    favicon_url: string | null;
};

const toggles = [
    ['registration_open', 'Open registration', 'Allow visitors to create an account.'],
    ['guest_uploads_enabled', 'Guest uploads', 'Send uploads from signed-out visitors to quarantine.'],
    ['thumbnails_enabled', 'Generate thumbnails', 'Generate previews for supported images and browser video uploads.'],
    ['folder_zip_enabled', 'Folder ZIP downloads', 'Allow users to download their folders as ZIP archives.'],
] as const;

export function InstanceSettingsEditor({ settings }: { settings: InstanceSettings }) {
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState('');
    const [error, setError] = useState('');
    const [quotaError, setQuotaError] = useState('');

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving) return;

        const form = event.currentTarget;
        const data = new FormData(form);
        const quota = readQuotaBytes(data);
        setStatus('');
        setError('');
        setQuotaError('');
        if (Number.isNaN(quota)) {
            setQuotaError('Enter a nonnegative amount in MiB or GiB within the supported range.');
            const control = form.elements.namedItem('quota_bytes');
            if (control instanceof HTMLElement) control.focus();
            return;
        }

        const displayName = formText(data, 'display_name').trim();
        const body: Partial<InstanceSettings> = {};
        if (displayName !== settings.display_name) body.display_name = displayName;
        if (quota !== settings.default_quota_bytes) body.default_quota_bytes = quota;
        for (const [field] of toggles) {
            const enabled = data.has(field);
            if (enabled !== settings[field]) body[field] = enabled;
        }
        if (Object.keys(body).length === 0) {
            setStatus('Settings are up to date.');
            return;
        }

        setSaving(true);
        try {
            await requestJson('/admin/settings', { method: 'PATCH', body });
            setStatus('Settings saved.');
            router.reload();
        } catch (failure) {
            if (failure instanceof ApiError) {
                setError(failure.fields.display_name?.[0] ?? failure.message);
                setQuotaError(failure.fields.default_quota_bytes?.[0] ?? '');
            } else {
                setError('Settings could not be saved.');
            }
        } finally {
            setSaving(false);
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Instance settings</CardTitle>
                <CardDescription>Manage branding, access, and uploads across the instance.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
                <form
                    onSubmit={save}
                    key={JSON.stringify([
                        settings.display_name,
                        settings.default_quota_bytes,
                        ...toggles.map(([field]) => settings[field]),
                    ])}
                >
                    <FieldGroup>
                        {error && (
                            <Alert variant="destructive">
                                <AlertDescription>{error}</AlertDescription>
                            </Alert>
                        )}
                        <div className="grid gap-5 md:grid-cols-2">
                            <Field>
                                <FieldLabel htmlFor="instance-display-name">Display name</FieldLabel>
                                <Input
                                    name="display_name"
                                    id="instance-display-name"
                                    required
                                    maxLength={80}
                                    defaultValue={settings.display_name}
                                    disabled={saving}
                                />
                            </Field>
                            <StorageQuotaField
                                id="instance-default-quota"
                                label="Default storage quota"
                                defaultBytes={settings.default_quota_bytes}
                                description="Leave blank for unlimited storage by default. Per-user limits take precedence."
                                error={quotaError}
                                disabled={saving}
                            />
                        </div>
                        <Table aria-label="Instance options">
                            <TableHeader>
                                <TableRow>
                                    <TableHead scope="col">Setting</TableHead>
                                    <TableHead scope="col" className="w-0 text-center">
                                        Enabled
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {toggles.map(([field, label, description]) => (
                                    <TableRow key={field}>
                                        <TableCell className="whitespace-normal">
                                            <FieldLabel htmlFor={`settings-${field}`} className="cursor-pointer">
                                                {label}
                                            </FieldLabel>
                                            <p
                                                id={`settings-${field}-description`}
                                                className="text-xs text-muted-foreground"
                                            >
                                                {description}
                                            </p>
                                        </TableCell>
                                        <TableCell>
                                            <Checkbox
                                                id={`settings-${field}`}
                                                name={field}
                                                defaultChecked={settings[field]}
                                                disabled={saving}
                                                aria-describedby={`settings-${field}-description`}
                                                className="mx-auto cursor-pointer"
                                            />
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                        <div className="flex flex-wrap items-center gap-3">
                            <Button type="submit" disabled={saving}>
                                {saving ? 'Saving…' : 'Save settings'}
                            </Button>
                            <span role="status" className="text-sm text-muted-foreground">
                                {status}
                            </span>
                        </div>
                    </FieldGroup>
                </form>
                <div className="grid gap-4 border-t pt-6 md:grid-cols-2">
                    <BrandImageField asset="logo" label="Logo" maxDimension={1024} url={settings.logo_url} />
                    <BrandImageField asset="favicon" label="Favicon" maxDimension={256} url={settings.favicon_url} />
                </div>
            </CardContent>
        </Card>
    );
}

function BrandImageField({
    asset,
    label,
    maxDimension,
    url,
}: {
    asset: 'logo' | 'favicon';
    label: string;
    maxDimension: number;
    url: string | null;
}) {
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('');
    const [error, setError] = useState('');
    const endpoint = `/admin/settings/${asset}`;
    const id = `instance-${asset}`;

    async function change(method: 'POST' | 'DELETE', form?: HTMLFormElement) {
        if (busy) return;
        setBusy(true);
        setStatus('');
        setError('');
        try {
            await requestJson(endpoint, { method, body: form && new FormData(form) });
            form?.reset();
            setStatus(method === 'POST' ? `${label} saved.` : `${label} removed.`);
            router.reload();
        } catch (failure) {
            setError(
                failure instanceof ApiError
                    ? (failure.fields.file?.[0] ?? failure.message)
                    : 'The image could not be changed.',
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <form
            className="flex flex-col items-start gap-3 rounded-lg border p-3"
            onSubmit={(event) => {
                event.preventDefault();
                void change('POST', event.currentTarget);
            }}
        >
            <Field data-invalid={Boolean(error)}>
                <FieldLabel htmlFor={id}>{label}</FieldLabel>
                {url && (
                    <img
                        alt={`Current ${asset}`}
                        src={url}
                        className="size-12 rounded-md border bg-background p-1 object-contain"
                    />
                )}
                <Input
                    id={id}
                    name="file"
                    type="file"
                    accept="image/png"
                    required
                    disabled={busy}
                    aria-invalid={Boolean(error)}
                    aria-describedby={`${id}-description`}
                    className="cursor-pointer"
                />
                <FieldDescription id={`${id}-description`}>
                    PNG, up to 1 MiB and {maxDimension} × {maxDimension} pixels.
                </FieldDescription>
                {error && <FieldError>{error}</FieldError>}
            </Field>
            <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" variant="outline" disabled={busy}>
                    {url ? `Replace ${asset}` : `Upload ${asset}`}
                </Button>
                {url && (
                    <Button type="button" variant="ghost" disabled={busy} onClick={() => void change('DELETE')}>
                        Remove
                    </Button>
                )}
            </div>
            <span role="status" className="text-sm text-muted-foreground">
                {status}
            </span>
        </form>
    );
}
