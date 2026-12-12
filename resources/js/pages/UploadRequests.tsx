import { Form, Head, router } from '@inertiajs/react';
import { Ban, Check, ChevronLeft, ChevronRight, Clock3, Copy, Inbox, Link2, Pencil, RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';

import { ButtonLink } from '@/components/button-link';
import { QuarantinedUploads } from '@/components/quarantined-uploads';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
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
    active: { label: 'Active', variant: 'success', icon: Check },
    revoked: { label: 'Revoked', variant: 'outline', icon: Ban },
    expired: { label: 'Expired', variant: 'outline', icon: Clock3 },
    full: { label: 'Limit reached', variant: 'secondary', icon: Inbox },
} as const;

export default function UploadRequests({
    links,
    current_page: currentPage,
    last_page: lastPage,
    default_lifetime_days: defaultLifetime,
}: Props) {
    const [notice, setNotice] = useState('');
    const [creating, setCreating] = useState(false);

    async function copy(url: string) {
        setNotice('');
        try {
            await navigator.clipboard.writeText(url);
            notifyCopied();
        } catch {
            setNotice('Could not copy the upload link. Try again.');
        }
    }

    return (
        <AppLayout>
            <Head title="Guest Uploads" />
            <header className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-col gap-2">
                    <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Guest Uploads</h1>
                    <p className="text-muted-foreground">Share upload links and review the files you receive.</p>
                </div>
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
            <Card>
                <CardHeader>
                    <CardTitle id="upload-links" role="heading" aria-level={2}>
                        Upload links
                    </CardTitle>
                </CardHeader>
                <CardContent className="min-w-0 flex flex-col gap-4">
                    {notice && (
                        <Alert variant="destructive">
                            <AlertDescription>{notice}</AlertDescription>
                        </Alert>
                    )}
                    {links.length === 0 ? (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Link2 />
                                </EmptyMedia>
                                <EmptyTitle>No upload links yet</EmptyTitle>
                                <EmptyDescription>Create a link to receive files from a guest.</EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    ) : (
                        <Table
                            aria-labelledby="upload-links"
                            scrollLabel="Upload links table"
                            className="min-w-[51rem] table-fixed"
                        >
                            <TableHeader>
                                <TableRow>
                                    <TableHead scope="col">Name</TableHead>
                                    <TableHead scope="col" className="w-32">
                                        Status
                                    </TableHead>
                                    <TableHead scope="col" className="w-29">
                                        Expires
                                    </TableHead>
                                    <TableHead scope="col" className="w-40">
                                        Size
                                    </TableHead>
                                    <TableHead scope="col" className="w-24">
                                        Files
                                    </TableHead>
                                    <TableHead scope="col" className="w-27 text-right">
                                        <span className="sr-only">Actions</span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {links.map((link) => (
                                    <TableRow key={link.id}>
                                        <TableHead scope="row" className="truncate" title={link.name ?? 'Upload link'}>
                                            {link.name ?? 'Upload link'}
                                        </TableHead>
                                        <TableCell>
                                            <UploadLinkStatus status={link.status} />
                                        </TableCell>
                                        <TableCell className="text-muted-foreground tabular-nums">
                                            <time dateTime={link.expires_at}>{link.expires_at.slice(0, 10)}</time>
                                        </TableCell>
                                        <TableCell className="text-muted-foreground tabular-nums">
                                            {formatBytes(link.received_bytes)}
                                            {link.max_bytes !== null && ` / ${formatBytes(link.max_bytes)}`}
                                        </TableCell>
                                        <TableCell className="text-muted-foreground tabular-nums">
                                            {link.received_files}
                                            {link.max_files !== null && ` / ${link.max_files}`}
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex justify-end gap-0.5">
                                                {link.url && (
                                                    <Button
                                                        type="button"
                                                        size="icon-sm"
                                                        variant="ghost"
                                                        aria-label="Copy link"
                                                        title="Copy link"
                                                        onClick={() => {
                                                            if (link.url) void copy(link.url);
                                                        }}
                                                    >
                                                        <Copy aria-hidden="true" />
                                                    </Button>
                                                )}
                                                <RenameUploadLink link={link} />
                                                {link.url && <RevokeUploadLink link={link} />}
                                                {link.can_reactivate && (
                                                    <ReactivateUploadLink
                                                        id={link.id}
                                                        defaultLifetime={defaultLifetime}
                                                    />
                                                )}
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>
                {lastPage > 1 && (
                    <CardFooter className="border-t">
                        <nav aria-label="Upload request pages" className="flex flex-wrap items-center gap-3">
                            {currentPage > 1 && (
                                <ButtonLink href={`${pagePath}?page=${currentPage - 1}`} variant="outline" size="sm">
                                    <ChevronLeft data-icon="inline-start" />
                                    Previous
                                </ButtonLink>
                            )}
                            <span className="text-sm text-muted-foreground">
                                Page {currentPage} of {lastPage}
                            </span>
                            {currentPage < lastPage && (
                                <ButtonLink href={`${pagePath}?page=${currentPage + 1}`} variant="outline" size="sm">
                                    Next
                                    <ChevronRight data-icon="inline-end" />
                                </ButtonLink>
                            )}
                        </nav>
                    </CardFooter>
                )}
            </Card>
            <section aria-labelledby="guest-quarantine" className="flex min-w-0 flex-col gap-4">
                <h2 id="guest-quarantine" className="text-lg font-semibold">
                    Quarantine
                </h2>
                <QuarantinedUploads endpoint="/library/quarantine" />
            </section>
        </AppLayout>
    );
}

function UploadLinkStatus({ status }: { status: UploadLink['status'] }) {
    const { label, variant, icon: Icon } = statuses[status];
    return (
        <Badge variant={variant}>
            <Icon data-icon="inline-start" />
            {label}
        </Badge>
    );
}

function RevokeUploadLink({ link }: { link: UploadLink }) {
    const cancelButton = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const name = link.name ?? 'Upload link';

    async function revoke() {
        setBusy(true);
        setError('');
        try {
            await requestJson(`${pagePath}/${link.id}`, { method: 'DELETE' });
            setOpen(false);
            router.reload({ only: ['links'], onFinish: () => setBusy(false) });
        } catch {
            setBusy(false);
            setError('Could not revoke the upload link. Try again.');
        }
    }

    return (
        <AlertDialog
            open={open}
            onOpenChange={(next) => {
                if (busy) return;
                if (next) setError('');
                setOpen(next);
            }}
        >
            <AlertDialogTrigger
                render={
                    <Button
                        variant="ghost-destructive"
                        size="icon-sm"
                        disabled={busy}
                        aria-label={`Revoke ${name}`}
                        title="Revoke link"
                    />
                }
            >
                <Ban />
            </AlertDialogTrigger>
            <AlertDialogContent initialFocus={cancelButton}>
                <AlertDialogHeader>
                    <AlertDialogTitle>Revoke upload link?</AlertDialogTitle>
                    <AlertDialogDescription>Guests can no longer upload through “{name}”.</AlertDialogDescription>
                </AlertDialogHeader>
                {error && (
                    <Alert variant="destructive">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel ref={cancelButton} disabled={busy}>
                        Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void revoke()}>
                        {busy ? <Spinner data-icon="inline-start" /> : <Ban data-icon="inline-start" />}
                        Revoke link
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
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
