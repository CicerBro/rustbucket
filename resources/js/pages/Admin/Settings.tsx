import { Head } from '@inertiajs/react';
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon, UsersIcon } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

import { type AdminAccount, UserEditor } from '@/components/admin/user-editor';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/app-layout';
import { ApiError, requestJson } from '@/lib/api';
import { formText } from '@/lib/form-data';
import { formatBytes } from '@/lib/format-bytes';

type SettingsProps = {
    max_file_bytes: number;
    default_quota_bytes: number | null;
    storage_driver: string;
    database_driver: string;
};

type AccountPage = {
    data: AdminAccount[];
    current_page: number;
    last_page: number;
    total: number;
};

type AccountPageResult = { key: string; accounts: AccountPage } | { key: string; error: string };

const storageNames: Record<string, string> = {
    local: 'Local disk',
    s3: 'S3 compatible',
    laravel_cloud: 'Laravel Cloud',
    read_through: 'Read-through',
    unconfigured: 'Unconfigured',
};

export default function AdminSettings({
    max_file_bytes,
    default_quota_bytes,
    storage_driver,
    database_driver,
}: SettingsProps) {
    const configuration = [
        { label: 'Storage backend', value: storageNames[storage_driver] ?? storage_driver },
        { label: 'Database', value: database_driver === 'sqlite' ? 'SQLite' : database_driver },
        { label: 'Maximum file size', value: formatBytes(max_file_bytes) },
        {
            label: 'Default storage quota',
            value: default_quota_bytes === null ? 'Unlimited' : formatBytes(default_quota_bytes),
        },
    ];

    return (
        <AppLayout>
            <Head title="Admin settings" />
            <div className="flex flex-col gap-8">
                <header className="flex flex-col gap-2">
                    <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Admin settings</h1>
                    <p className="text-muted-foreground">Manage users and review instance configuration.</p>
                </header>
                <UserDirectory />
                <Card>
                    <CardHeader>
                        <CardTitle>Instance configuration</CardTitle>
                        <CardDescription>Storage and database settings from your server configuration.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <dl className="grid grid-cols-2 gap-5 lg:grid-cols-4">
                            {configuration.map(({ label, value }) => (
                                <div key={label} className="flex flex-col gap-1">
                                    <dt className="text-muted-foreground">{label}</dt>
                                    <dd className="font-medium">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}

function UserDirectory() {
    const [query, setQuery] = useState({ search: '', page: 1 });
    const [revision, refresh] = useState(0);
    const [result, setResult] = useState<AccountPageResult>();
    const [notice, setNotice] = useState('');
    const queryString = new URLSearchParams({ page: String(query.page), search: query.search }).toString();
    const key = `${revision}/${queryString}`;

    useEffect(() => {
        let current = true;
        void requestJson<AccountPage>(`/admin/users?${queryString}`)
            .then((accounts) => {
                if (current) setResult({ key, accounts });
            })
            .catch((failure: unknown) => {
                if (current) {
                    setResult({
                        key,
                        error: failure instanceof ApiError ? failure.message : 'Users could not be loaded.',
                    });
                }
            });
        return () => {
            current = false;
        };
    }, [key, queryString]);

    const resolved = result?.key === key ? result : undefined;
    const accounts = result && 'accounts' in result ? result.accounts : undefined;
    const error = resolved && 'error' in resolved ? resolved.error : undefined;

    function search(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const searchTerm = formText(new FormData(event.currentTarget), 'search').trim();
        setQuery({ search: searchTerm, page: 1 });
    }

    function saved(account: AdminAccount, created: boolean) {
        setNotice(created ? `Created ${account.name}.` : `Saved changes for ${account.name}.`);
        refresh((value) => value + 1);
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Users</CardTitle>
                <CardDescription>Provision accounts and manage storage quotas.</CardDescription>
                <CardAction>
                    <UserEditor onSaved={saved} />
                </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                <search>
                    <form action="/admin/settings" method="get" aria-label="Search users" onSubmit={search}>
                        <FieldGroup className="max-w-sm">
                            <Field>
                                <FieldLabel htmlFor="account-search">Find a user</FieldLabel>
                                <div className="flex gap-2">
                                    <Input
                                        type="search"
                                        id="account-search"
                                        name="search"
                                        placeholder="Name or email"
                                        maxLength={255}
                                        autoComplete="off"
                                        className="min-w-0"
                                    />
                                    <Button type="submit" variant="outline">
                                        <SearchIcon data-icon="inline-start" />
                                        Search
                                    </Button>
                                </div>
                            </Field>
                        </FieldGroup>
                    </form>
                </search>
                <div role="status">
                    {notice && (
                        <Alert>
                            <AlertDescription>{notice}</AlertDescription>
                        </Alert>
                    )}
                </div>
                {error && (
                    <Alert variant="destructive">
                        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                            {error}
                            <Button
                                size="sm"
                                variant="outline"
                                type="button"
                                onClick={() => refresh((value) => value + 1)}
                            >
                                Retry
                            </Button>
                        </AlertDescription>
                    </Alert>
                )}
                {!resolved && (
                    <div className="flex items-center gap-2 py-4 text-muted-foreground" role="status">
                        <Spinner aria-hidden="true" />
                        Loading users
                    </div>
                )}
                {!error &&
                    accounts &&
                    (accounts.data.length === 0 ? (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <UsersIcon />
                                </EmptyMedia>
                                <EmptyTitle>{query.search ? 'No matching users' : 'No users yet'}</EmptyTitle>
                                <EmptyDescription>
                                    {query.search ? 'Try another name or email address.' : 'Add a user to get started.'}
                                </EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    ) : (
                        <AccountTable
                            accounts={accounts}
                            onSaved={saved}
                            onPage={(page) => setQuery({ ...query, page })}
                        />
                    ))}
            </CardContent>
        </Card>
    );
}

function AccountTable({
    accounts,
    onSaved,
    onPage,
}: {
    accounts: AccountPage;
    onSaved: (account: AdminAccount, created: boolean) => void;
    onPage: (page: number) => void;
}) {
    const { current_page: currentPage, last_page: lastPage } = accounts;
    return (
        <div className="@container flex flex-col gap-4">
            <Table>
                <TableCaption className="sr-only">User accounts</TableCaption>
                <TableHeader>
                    <TableRow>
                        <TableHead scope="col">Account</TableHead>
                        <TableHead scope="col" className="hidden @lg:table-cell">
                            Role
                        </TableHead>
                        <TableHead scope="col" className="hidden @lg:table-cell">
                            Storage quota
                        </TableHead>
                        <TableHead scope="col" className="w-0 text-right">
                            <span className="sr-only">Actions</span>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {accounts.data.map((account) => {
                        const role = account.is_admin ? 'Administrator' : 'User';
                        const quota =
                            account.quota_bytes === null ? 'Instance default' : formatBytes(account.quota_bytes);
                        return (
                            <TableRow key={account.id}>
                                <TableCell className="whitespace-normal">
                                    <div className="flex flex-col gap-1">
                                        <span className="font-medium break-words">{account.name}</span>
                                        <span className="text-muted-foreground break-all">{account.email}</span>
                                        <div className="flex flex-wrap items-center gap-2 @lg:hidden">
                                            <Badge variant={account.is_admin ? 'secondary' : 'outline'}>{role}</Badge>
                                            <span className="text-xs text-muted-foreground">{quota} quota</span>
                                        </div>
                                    </div>
                                </TableCell>
                                <TableCell className="hidden @lg:table-cell">
                                    <Badge variant={account.is_admin ? 'secondary' : 'outline'}>{role}</Badge>
                                </TableCell>
                                <TableCell className="hidden @lg:table-cell">{quota}</TableCell>
                                <TableCell className="text-right">
                                    <UserEditor account={account} onSaved={onSaved} />
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                    {accounts.total} {accounts.total === 1 ? 'user' : 'users'}
                </p>
                {lastPage > 1 && (
                    <nav aria-label="User pages" className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            disabled={currentPage === 1}
                            onClick={() => onPage(currentPage - 1)}
                            aria-label="Previous page"
                        >
                            <ChevronLeftIcon />
                        </Button>
                        <span className="text-sm text-muted-foreground">
                            Page {currentPage} of {lastPage}
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            disabled={currentPage === lastPage}
                            onClick={() => onPage(currentPage + 1)}
                            aria-label="Next page"
                        >
                            <ChevronRightIcon />
                        </Button>
                    </nav>
                )}
            </div>
        </div>
    );
}
