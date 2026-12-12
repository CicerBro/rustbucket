import { Head } from '@inertiajs/react';
import { HistoryIcon, UserRoundIcon } from 'lucide-react';

import { type LibraryStats, LibraryStatCards } from '@/components/library-stat-cards';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/app-layout';

interface RecentSignIn {
    id: number;
    name: string;
    email: string;
    last_signed_in_at: string;
}

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function AdminOverview({
    stats,
    recent_sign_ins: recentSignIns,
}: {
    stats: LibraryStats & { users: number };
    recent_sign_ins: RecentSignIn[];
}) {
    return (
        <AppLayout>
            <Head title="Admin overview" />
            <div className="flex flex-col gap-8">
                <header className="flex flex-col gap-2">
                    <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Admin overview</h1>
                    <p className="text-muted-foreground">Storage, content, and users across this instance.</p>
                </header>
                <LibraryStatCards stats={stats} users={stats.users} />
                <Card>
                    <CardHeader>
                        <CardTitle id="recent-sign-ins" role="heading" aria-level={2}>
                            Recent sign-ins
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {recentSignIns.length === 0 ? (
                            <Empty>
                                <EmptyHeader>
                                    <EmptyMedia variant="icon">
                                        <HistoryIcon />
                                    </EmptyMedia>
                                    <EmptyTitle>No sign-ins recorded yet</EmptyTitle>
                                </EmptyHeader>
                            </Empty>
                        ) : (
                            <Table aria-labelledby="recent-sign-ins">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead scope="col">User</TableHead>
                                        <TableHead scope="col" className="w-1/3 text-right">
                                            Last sign-in
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {recentSignIns.map((user) => (
                                        <TableRow key={user.id}>
                                            <TableHead
                                                scope="row"
                                                className="h-auto py-2 whitespace-normal wrap-anywhere"
                                            >
                                                <div className="flex items-center gap-3">
                                                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
                                                        <UserRoundIcon
                                                            className="size-4 text-muted-foreground"
                                                            aria-hidden="true"
                                                        />
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div>{user.name}</div>
                                                        <div className="font-normal text-muted-foreground">
                                                            {user.email}
                                                        </div>
                                                    </div>
                                                </div>
                                            </TableHead>
                                            <TableCell className="text-right whitespace-normal text-muted-foreground">
                                                <time dateTime={user.last_signed_in_at}>
                                                    {dates.format(new Date(user.last_signed_in_at))}
                                                </time>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}
