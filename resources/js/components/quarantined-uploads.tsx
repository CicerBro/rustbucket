import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, InboxIcon, SearchIcon, XIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

import { FileTypeIcon } from '@/components/library/file-type-icon';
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
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError, requestJson } from '@/lib/api';
import { formText } from '@/lib/form-data';
import { formatBytes } from '@/lib/format-bytes';

const categories = [
    { value: 'all', label: 'All types' },
    { value: 'images', label: 'Images' },
    { value: 'video', label: 'Video' },
    { value: 'audio', label: 'Audio' },
    { value: 'docs', label: 'Docs' },
    { value: 'other', label: 'Other' },
];

interface QuarantinedUpload {
    id: number;
    name: string;
    mime_type: string;
    size: number;
    is_rejecting: boolean;
}

interface UploadPage {
    data: QuarantinedUpload[];
    current_page: number;
    last_page: number;
}

type Result = { key: string; uploads: UploadPage } | { key: string; message: string };

export function QuarantinedUploads({ endpoint }: { endpoint: string }) {
    const [query, setQuery] = useState({ q: '', category: 'all', page: 1 });
    const [result, setResult] = useState<Result>();
    const [revision, refetch] = useState(0);
    const [rejecting, setRejecting] = useState<QuarantinedUpload>();
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<{ message: string; failed?: boolean }>();
    const params = new URLSearchParams({ q: query.q, page: String(query.page) });
    if (query.category !== 'all') params.set('category', query.category);
    const queryString = params.toString();
    const key = `${revision}/${queryString}`;

    useEffect(() => {
        let current = true;
        void requestJson<UploadPage>(`${endpoint}/items?${queryString}`).then(
            (uploads) => {
                if (current) setResult({ key, uploads });
            },
            () => {
                if (current) setResult({ key, message: 'Could not load quarantined uploads.' });
            },
        );
        return () => {
            current = false;
        };
    }, [endpoint, key, queryString]);

    const resolved = result?.key === key ? result : undefined;
    const uploads = resolved && 'uploads' in resolved ? resolved.uploads : undefined;
    const error = resolved && 'message' in resolved ? resolved.message : undefined;

    function search(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const q = formText(new FormData(event.currentTarget), 'q').trim();
        setQuery({ ...query, q, page: 1 });
    }

    async function review(upload: QuarantinedUpload, approve: boolean) {
        setBusy(true);
        setNotice(undefined);
        try {
            const path = `${endpoint}/${upload.id}`;
            if (approve) {
                await requestJson(`${path}/approval`, { method: 'POST' });
            } else {
                await requestJson(path, { method: 'DELETE' });
            }
            setNotice({
                message: approve
                    ? `${upload.name} was added to your files as private.`
                    : `${upload.name} was rejected.`,
            });
            if (uploads?.data.length === 1 && query.page > 1) {
                setQuery((value) => ({ ...value, page: Math.max(1, value.page - 1) }));
            }
        } catch (error) {
            setNotice({
                failed: true,
                message:
                    error instanceof ApiError
                        ? (Object.values(error.fields).flat()[0] ?? error.message)
                        : 'Could not review the upload.',
            });
        } finally {
            setRejecting(undefined);
            setBusy(false);
            refetch((value) => value + 1);
        }
    }

    return (
        <>
            <div className="flex min-w-0 flex-col gap-4">
                <div role="status">
                    {notice && (
                        <Alert variant={notice.failed ? 'destructive' : 'default'}>
                            <AlertDescription>{notice.message}</AlertDescription>
                        </Alert>
                    )}
                </div>
                <Card>
                    <CardContent className="@container flex flex-col gap-4">
                        <div className="flex flex-wrap gap-3">
                            <search>
                                <form className="flex gap-2" onSubmit={search}>
                                    <Input
                                        type="search"
                                        name="q"
                                        aria-label="Search by filename"
                                        placeholder="Search filenames"
                                        maxLength={255}
                                    />
                                    <Button type="submit" variant="outline">
                                        <SearchIcon data-icon="inline-start" /> Search
                                    </Button>
                                </form>
                            </search>
                            <Select
                                items={categories}
                                value={query.category}
                                onValueChange={(category) =>
                                    setQuery({ ...query, category: category ?? 'all', page: 1 })
                                }
                            >
                                <SelectTrigger aria-label="File type" className="cursor-pointer">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {categories.map(({ value, label }) => (
                                        <SelectItem key={value} value={value} className="cursor-pointer">
                                            {label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        {!resolved && (
                            <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                                <Spinner aria-hidden="true" /> Loading uploads
                            </p>
                        )}
                        {error && (
                            <Alert variant="destructive">
                                <AlertDescription>
                                    {error}{' '}
                                    <Button size="sm" variant="outline" onClick={() => refetch((value) => value + 1)}>
                                        Retry
                                    </Button>
                                </AlertDescription>
                            </Alert>
                        )}
                        {uploads && uploads.data.length === 0 && (
                            <Empty>
                                <EmptyHeader>
                                    <EmptyMedia variant="icon">
                                        <InboxIcon />
                                    </EmptyMedia>
                                    <EmptyTitle>
                                        {query.q || query.category !== 'all'
                                            ? 'No matching uploads'
                                            : 'No guest uploads to review'}
                                    </EmptyTitle>
                                </EmptyHeader>
                            </Empty>
                        )}
                        {!!uploads?.data.length && (
                            <Table aria-label="Quarantined uploads">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead scope="col">File</TableHead>
                                        <TableHead scope="col">Size</TableHead>
                                        <TableHead scope="col" className="text-right">
                                            Actions
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {uploads.data.map((upload) => (
                                        <TableRow key={upload.id}>
                                            <TableCell className="w-full whitespace-normal">
                                                <div className="flex items-center gap-2.5">
                                                    <FileTypeIcon name={upload.name} mimeType={upload.mime_type} />
                                                    <div className="min-w-0">
                                                        {upload.is_rejecting ? (
                                                            <span className="block font-medium wrap-anywhere">
                                                                {upload.name}
                                                            </span>
                                                        ) : (
                                                            <a
                                                                href={`${endpoint}/${upload.id}/download`}
                                                                className="font-medium wrap-anywhere hover:underline"
                                                                download
                                                            >
                                                                {upload.name}
                                                            </a>
                                                        )}
                                                        <span className="block text-xs wrap-anywhere text-muted-foreground">
                                                            {upload.mime_type}
                                                        </span>
                                                    </div>
                                                </div>
                                            </TableCell>
                                            <TableCell>{formatBytes(upload.size)}</TableCell>
                                            <TableCell>
                                                <div className="flex justify-end gap-2">
                                                    {!upload.is_rejecting && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={busy}
                                                            aria-label={`Approve ${upload.name}`}
                                                            title="Approve"
                                                            onClick={() => void review(upload, true)}
                                                        >
                                                            <CheckIcon data-icon="inline-start" />
                                                            <span className="hidden @md:inline">Approve</span>
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={busy}
                                                        aria-label={`${upload.is_rejecting ? 'Retry rejection for' : 'Reject'} ${upload.name}`}
                                                        title={upload.is_rejecting ? 'Retry rejection' : 'Reject'}
                                                        onClick={() => setRejecting(upload)}
                                                    >
                                                        <XIcon data-icon="inline-start" />
                                                        <span className="hidden @md:inline">
                                                            {upload.is_rejecting ? 'Retry rejection' : 'Reject'}
                                                        </span>
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                        {uploads && uploads.last_page > 1 && (
                            <nav aria-label="Quarantine pages" className="flex items-center justify-end gap-2">
                                <Button
                                    size="icon-sm"
                                    variant="outline"
                                    disabled={busy || uploads.current_page <= 1}
                                    onClick={() => setQuery({ ...query, page: uploads.current_page - 1 })}
                                    aria-label="Previous page"
                                >
                                    <ChevronLeftIcon />
                                </Button>
                                <span className="text-sm text-muted-foreground">
                                    Page {uploads.current_page} of {uploads.last_page}
                                </span>
                                <Button
                                    size="icon-sm"
                                    variant="outline"
                                    disabled={busy || uploads.current_page >= uploads.last_page}
                                    onClick={() => setQuery({ ...query, page: uploads.current_page + 1 })}
                                    aria-label="Next page"
                                >
                                    <ChevronRightIcon />
                                </Button>
                            </nav>
                        )}
                    </CardContent>
                </Card>
            </div>
            <AlertDialog
                open={rejecting !== undefined}
                onOpenChange={(open) => {
                    if (!open && !busy) setRejecting(undefined);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Reject this upload?</AlertDialogTitle>
                        <AlertDialogDescription>{rejecting?.name} will be permanently deleted.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={busy}
                            onClick={() => {
                                if (rejecting) void review(rejecting, false);
                            }}
                        >
                            {busy ? <Spinner data-icon="inline-start" /> : <XIcon data-icon="inline-start" />}
                            Reject
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
