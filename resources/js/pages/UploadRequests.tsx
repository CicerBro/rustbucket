import { Form, Head, router } from '@inertiajs/react';
import { Ban, Copy, Link2, Pencil, RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { ButtonLink } from '@/components/button-link';
import { QuarantinedUploads } from '@/components/quarantined-uploads';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/app-layout';
import { requestJson } from '@/lib/api';
import { formatBytes } from '@/lib/format-bytes';
import { notifyCopied } from '@/lib/toast';

interface UploadLink {
    id: number;
    name: string | null;
    status: 'active' | 'revoked' | 'expired' | 'full';
    expires_at: string;
    can_reactivate: boolean;
    max_files: number | null;
    max_bytes: number | null;
    received_files: number;
    received_bytes: number;
    url: string | null;
}

interface Props {
    links: UploadLink[];
    current_page: number;
    last_page: number;
    default_lifetime_days: number;
}

const pagePath = '/dashboard/upload-requests';
const statuses = {
    active: { label: 'Active', color: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300' },
    revoked: { label: 'Revoked', color: 'bg-destructive/15 text-destructive' },
    expired: { label: 'Expired', color: 'bg-amber-500/15 text-amber-900 dark:text-amber-300' },
    full: { label: 'Limit reached', color: 'bg-violet-500/15 text-violet-800 dark:text-violet-300' },
};

export default function UploadRequests({
    links,
    current_page: currentPage,
    last_page: lastPage,
    default_lifetime_days: defaultLifetime,
}: Props) {
    const [revoking, setRevoking] = useState<number>();
    const [notice, setNotice] = useState('');
    const [creating, setCreating] = useState(false);

    async function copy(url: string) {
        setNotice('');
        try {
            await navigator.clipboard.writeText(url);
            notifyCopied();
        } catch {
            setNotice('Could not copy the link. Select and copy the URL from its text field.');
        }
    }

    async function revoke(id: number) {
        setNotice('');
        setRevoking(id);
        try {
            await requestJson(`${pagePath}/${id}`, { method: 'DELETE' });
            router.reload({ onFinish: () => setRevoking(undefined) });
        } catch {
            setRevoking(undefined);
            setNotice('Could not revoke the upload link. Try again.');
        }
    }

    return (
        <AppLayout>
            <Head title="Guest Uploads" />
            <header className="flex flex-wrap items-center justify-between gap-4">
                <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Guest Uploads</h1>
                <Dialog open={creating} onOpenChange={setCreating}>
                    <DialogTrigger render={<Button />}>
                        <Link2 data-icon="inline-start" /> Create upload link
                    </DialogTrigger>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Create upload link</DialogTitle>
                            <DialogDescription>
                                Anyone with the link can send files to your quarantine.
                            </DialogDescription>
                        </DialogHeader>
                        <Form
                            action={pagePath}
                            method="post"
                            onSuccess={() => setCreating(false)}
                            className="flex flex-col gap-4"
                        >
                            {({ errors, processing }) => (
                                <>
                                    <LinkNameField id="new-link-name" error={errors.name} />
                                    <LifetimeDaysField
                                        id="new-link-lifetime"
                                        defaultLifetime={defaultLifetime}
                                        error={errors.lifetime_days}
                                    />
                                    <Field data-invalid={Boolean(errors.max_files)}>
                                        <FieldLabel htmlFor="max_files">Maximum files</FieldLabel>
                                        <Input
                                            id="max_files"
                                            name="max_files"
                                            type="number"
                                            min={1}
                                            placeholder="Unlimited"
                                            aria-invalid={Boolean(errors.max_files)}
                                        />
                                        <FieldError>{errors.max_files}</FieldError>
                                    </Field>
                                    <Field data-invalid={Boolean(errors.max_total_mib)}>
                                        <FieldLabel htmlFor="max_total_mib">
                                            Total size across all files (MiB)
                                        </FieldLabel>
                                        <Input
                                            id="max_total_mib"
                                            name="max_total_mib"
                                            type="number"
                                            min={1}
                                            placeholder="Unlimited"
                                            aria-invalid={Boolean(errors.max_total_mib)}
                                        />
                                        <FieldDescription>1 GiB equals 1,024 MiB.</FieldDescription>
                                        <FieldError>{errors.max_total_mib}</FieldError>
                                    </Field>
                                    <DialogFooter>
                                        <DialogClose
                                            render={<Button variant="outline" type="button" disabled={processing} />}
                                        >
                                            Cancel
                                        </DialogClose>
                                        <Button type="submit" disabled={processing}>
                                            Create link
                                        </Button>
                                    </DialogFooter>
                                </>
                            )}
                        </Form>
                    </DialogContent>
                </Dialog>
            </header>
            <section aria-labelledby="upload-links" className="flex min-w-0 flex-col gap-4">
                <h2 id="upload-links" className="text-lg font-semibold">
                    Upload links
                </h2>
                {notice && (
                    <Alert variant="destructive">
                        <AlertDescription>{notice}</AlertDescription>
                    </Alert>
                )}
                <Table aria-labelledby="upload-links">
                    <TableHeader>
                        <TableRow>
                            <TableHead scope="col">Name</TableHead>
                            <TableHead scope="col">Status</TableHead>
                            <TableHead scope="col">Expires</TableHead>
                            <TableHead scope="col">Files</TableHead>
                            <TableHead scope="col">Size</TableHead>
                            <TableHead scope="col">Link</TableHead>
                            <TableHead scope="col" className="text-right">
                                Actions
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {links.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">
                                    No upload links yet.
                                </TableCell>
                            </TableRow>
                        )}
                        {links.map((link) => (
                            <TableRow key={link.id}>
                                <TableCell className="min-w-28 max-w-60 font-medium break-words whitespace-normal">
                                    {link.name ?? 'Upload link'}
                                </TableCell>
                                <TableCell>
                                    <Badge variant="outline" className={statuses[link.status].color}>
                                        {statuses[link.status].label}
                                    </Badge>
                                </TableCell>
                                <TableCell>
                                    <time dateTime={link.expires_at}>{link.expires_at.slice(0, 10)}</time>
                                </TableCell>
                                <TableCell className="tabular-nums">
                                    {link.received_files}
                                    {link.max_files !== null && ` / ${link.max_files}`}
                                </TableCell>
                                <TableCell className="tabular-nums">
                                    {formatBytes(link.received_bytes)}
                                    {link.max_bytes !== null && ` / ${formatBytes(link.max_bytes)}`}
                                </TableCell>
                                <TableCell className="w-full min-w-36">
                                    {link.url && (
                                        <InputGroup>
                                            <InputGroupInput
                                                readOnly
                                                value={link.url}
                                                aria-label="Secret upload link"
                                                onFocus={(event) => event.currentTarget.select()}
                                                className="text-xs"
                                            />
                                            <InputGroupAddon align="inline-end">
                                                <InputGroupButton
                                                    size="icon-xs"
                                                    aria-label="Copy link"
                                                    title="Copy link"
                                                    className="transition-opacity [@media(hover:hover)]:opacity-0 group-hover/input-group:opacity-100 group-focus-within/input-group:opacity-100"
                                                    onClick={() => void copy(link.url!)}
                                                >
                                                    <Copy aria-hidden="true" />
                                                </InputGroupButton>
                                            </InputGroupAddon>
                                        </InputGroup>
                                    )}
                                </TableCell>
                                <TableCell>
                                    <div className="flex justify-end gap-2">
                                        <RenameUploadLink link={link} />
                                        {link.url && (
                                            <Button
                                                variant="ghost"
                                                type="button"
                                                size="icon-sm"
                                                aria-label="Revoke link"
                                                title="Revoke link"
                                                disabled={revoking !== undefined}
                                                onClick={() => void revoke(link.id)}
                                            >
                                                <Ban aria-hidden="true" />
                                            </Button>
                                        )}
                                        {link.can_reactivate && (
                                            <ReactivateUploadLink id={link.id} defaultLifetime={defaultLifetime} />
                                        )}
                                    </div>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
                {lastPage > 1 && (
                    <nav aria-label="Upload request pages" className="flex flex-wrap items-center gap-3">
                        {currentPage > 1 && (
                            <ButtonLink href={`${pagePath}?page=${currentPage - 1}`} variant="outline">
                                Previous
                            </ButtonLink>
                        )}
                        <span className="text-sm text-muted-foreground">
                            Page {currentPage} of {lastPage}
                        </span>
                        {currentPage < lastPage && (
                            <ButtonLink href={`${pagePath}?page=${currentPage + 1}`} variant="outline">
                                Next
                            </ButtonLink>
                        )}
                    </nav>
                )}
            </section>
            <section aria-labelledby="guest-quarantine" className="flex min-w-0 flex-col gap-4">
                <h2 id="guest-quarantine" className="text-lg font-semibold">
                    Quarantine
                </h2>
                <QuarantinedUploads endpoint="/library/quarantine" />
            </section>
        </AppLayout>
    );
}

function LinkNameField({ id, name, error }: { id: string; name?: string | null; error?: string }) {
    return (
        <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor={id}>Link name (optional)</FieldLabel>
            <Input id={id} name="name" defaultValue={name ?? ''} maxLength={120} aria-invalid={Boolean(error)} />
            <FieldError>{error}</FieldError>
        </Field>
    );
}

function LifetimeDaysField({ id, defaultLifetime, error }: { id: string; defaultLifetime: number; error?: string }) {
    return (
        <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor={id}>Lifetime in days</FieldLabel>
            <Input
                id={id}
                name="lifetime_days"
                type="number"
                min={1}
                max={36500}
                defaultValue={defaultLifetime}
                aria-invalid={Boolean(error)}
            />
            <FieldError>{error}</FieldError>
        </Field>
    );
}

function RenameUploadLink({ link }: { link: UploadLink }) {
    const [open, setOpen] = useState(false);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger
                render={
                    <Button variant="ghost" type="button" size="icon-sm" aria-label="Rename link" title="Rename link" />
                }
            >
                <Pencil aria-hidden="true" />
            </DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Rename upload link</DialogTitle>
                </DialogHeader>
                <Form
                    action={`${pagePath}/${link.id}`}
                    method="patch"
                    options={{ preserveScroll: true }}
                    onSuccess={() => setOpen(false)}
                    className="flex flex-col gap-4"
                >
                    {({ errors, processing }) => (
                        <>
                            <LinkNameField id={`link-name-${link.id}`} name={link.name} error={errors.name} />
                            <DialogFooter>
                                <DialogClose render={<Button variant="outline" type="button" disabled={processing} />}>
                                    Cancel
                                </DialogClose>
                                <Button type="submit" disabled={processing}>
                                    Save name
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </Form>
            </DialogContent>
        </Dialog>
    );
}

function ReactivateUploadLink({ id, defaultLifetime }: { id: number; defaultLifetime: number }) {
    const [open, setOpen] = useState(false);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger
                render={
                    <Button
                        variant="ghost"
                        type="button"
                        size="icon-sm"
                        aria-label="Reactivate link"
                        title="Reactivate link"
                    />
                }
            >
                <RotateCcw aria-hidden="true" />
            </DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Reactivate upload link</DialogTitle>
                    <DialogDescription>Anyone with the original link can upload again.</DialogDescription>
                </DialogHeader>
                <Form
                    action={`${pagePath}/${id}/activation`}
                    method="post"
                    options={{ preserveScroll: true }}
                    onSuccess={() => setOpen(false)}
                    className="flex flex-col gap-4"
                >
                    {({ errors, processing }) => (
                        <>
                            <LifetimeDaysField
                                id={`link-lifetime-${id}`}
                                defaultLifetime={defaultLifetime}
                                error={errors.lifetime_days}
                            />
                            <DialogFooter>
                                <DialogClose render={<Button variant="outline" type="button" disabled={processing} />}>
                                    Cancel
                                </DialogClose>
                                <Button type="submit" disabled={processing}>
                                    Reactivate
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </Form>
            </DialogContent>
        </Dialog>
    );
}
