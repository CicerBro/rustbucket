import { Head } from '@inertiajs/react';
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon, Trash2Icon, UsersIcon } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

import { type AdminAccount, DeleteUserDialog, UserEditor } from '@/components/admin/user-editor';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/app-layout';
import { ApiError, requestJson } from '@/lib/api';
import { formText } from '@/lib/form-data';
import { formatBytes } from '@/lib/format-bytes';

type AccountPage = {
    data: AdminAccount[];
    current_page: number;
    last_page: number;
    total: number;
};

type AccountPageResult = { key: string; accounts: AccountPage } | { key: string; error: string };

export default function AdminUsers() {
    const [query, setQuery] = useState({ search: '', page: 1 });
    const [revision, refresh] = useState(0);
    const [result, setResult] = useState<AccountPageResult>();
    const [notice, setNotice] = useState('');
    const [deletingUser, setDeletingUser] = useState<AdminAccount | null>(null);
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

    function deleted(account: AdminAccount) {
        setNotice(`Deleted ${account.name}.`);
        if (accounts?.data.length === 1 && query.page > 1) {
            setQuery((value) => ({ ...value, page: value.page - 1 }));
        }
        refresh((value) => value + 1);
    }

    return (
        <AppLayout>
            <Head title="Users" />
            <header className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Users</h1>
                <UserEditor onSaved={saved} />
            </header>
            <Card>
                <CardContent className="flex flex-col gap-4">
                    <search>
                        <form action="/admin/users" method="get" aria-label="Search users" onSubmit={search}>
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
                                        {query.search
                                            ? 'Try another name or email address.'
                                            : 'Add a user to get started.'}
                                    </EmptyDescription>
                                </EmptyHeader>
                            </Empty>
                        ) : (
                            <AccountTable
                                accounts={accounts}
                                onSaved={saved}
                                onDelete={setDeletingUser}
                                onPage={(page) => setQuery({ ...query, page })}
                            />
                        ))}
                    <DeleteUserDialog user={deletingUser} close={() => setDeletingUser(null)} onDeleted={deleted} />
                </CardContent>
            </Card>
        </AppLayout>
    );
}

function AccountTable({
    accounts,
    onSaved,
    onDelete,
    onPage,
}: {
    accounts: AccountPage;
    onSaved: (account: AdminAccount, created: boolean) => void;
    onDelete: (account: AdminAccount) => void;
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
                                    <div className="flex justify-end gap-2">
                                        <UserEditor account={account} onSaved={onSaved} />
                                        {!account.is_admin && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`Delete ${account.name}`}
                                                className="cursor-pointer text-destructive hover:text-destructive"
                                                onClick={() => onDelete(account)}
                                            >
                                                <Trash2Icon />
                                            </Button>
                                        )}
                                    </div>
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
