import { Head, router } from '@inertiajs/react';
import { UploadIcon } from 'lucide-react';

import { type LibraryStats, LibraryStatCards } from '@/components/library-stat-cards';
import { ButtonLink } from '@/components/button-link';
import { FileOpen } from '@/components/library/file-open';
import type { PreviewFile } from '@/components/library/items';
import { VisibilityButton } from '@/components/library/visibility-button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/format-bytes';

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function Dashboard({
    stats,
    quota_bytes,
    recent_files: recentFiles,
}: {
    stats: LibraryStats;
    quota_bytes: number | null;
    recent_files: PreviewFile[];
}) {
    return (
        <AppLayout>
            <Head title="Dashboard" />
            <div className="flex flex-col gap-8">
                <header className="flex flex-wrap items-end justify-between gap-4">
                    <div className="flex flex-col gap-2">
                        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Your library</h1>
                        <p className="text-muted-foreground">Storage and sharing activity for your account.</p>
                    </div>
                    <ButtonLink href="/dashboard/files#upload">
                        <UploadIcon data-icon="inline-start" />
                        Upload files
                    </ButtonLink>
                </header>
                <LibraryStatCards stats={stats} quotaBytes={quota_bytes} />
                <Card>
                    <CardHeader className="flex flex-wrap items-center justify-between gap-3">
                        <CardTitle role="heading" aria-level={2}>
                            Recent files
                        </CardTitle>
                        <ButtonLink variant="outline" href="/dashboard/files">
                            View all files
                        </ButtonLink>
                    </CardHeader>
                    <CardContent>
                        {recentFiles.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No files uploaded yet.</p>
                        ) : (
                            <Table aria-label="Recent files">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-full">File name</TableHead>
                                        <TableHead className="text-right">Size</TableHead>
                                        <TableHead className="hidden text-right sm:table-cell">Uploaded</TableHead>
                                        <TableHead className="text-right">Visibility</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {recentFiles.map((file) => (
                                        <TableRow key={file.id}>
                                            <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                                                <FileOpen
                                                    file={file}
                                                    className="font-medium"
                                                    onDeleted={() => router.reload({ only: ['stats', 'recent_files'] })}
                                                />
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums text-muted-foreground">
                                                {formatBytes(file.size)}
                                            </TableCell>
                                            <TableCell className="hidden text-right text-muted-foreground sm:table-cell">
                                                <time dateTime={file.created_at}>
                                                    {dates.format(new Date(file.created_at))}
                                                </time>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <VisibilityButton
                                                    item={file}
                                                    onChanged={() =>
                                                        new Promise<void>((resolve) =>
                                                            router.reload({
                                                                only: ['stats', 'recent_files'],
                                                                onFinish: () => resolve(),
                                                            }),
                                                        )
                                                    }
                                                />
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
