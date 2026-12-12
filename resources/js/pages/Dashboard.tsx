import { Head, router } from '@inertiajs/react';
import { ArrowRightIcon, FolderOpenIcon, UploadIcon } from 'lucide-react';

import { type LibraryStats, LibraryStatCards } from '@/components/library-stat-cards';
import { ButtonLink } from '@/components/button-link';
import { FileOpen } from '@/components/library/file-open';
import { FileTypeIcon } from '@/components/library/file-type-icon';
import type { PreviewFile } from '@/components/library/items';
import { VisibilityButton } from '@/components/library/visibility-button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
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
                    <CardHeader className="items-center">
                        <CardTitle id="recent-files" role="heading" aria-level={2}>
                            Recent files
                        </CardTitle>
                        <CardAction>
                            <ButtonLink variant="outline" size="sm" href="/dashboard/files">
                                View all files <ArrowRightIcon data-icon="inline-end" />
                            </ButtonLink>
                        </CardAction>
                    </CardHeader>
                    <CardContent className="@container">
                        {recentFiles.length === 0 ? (
                            <Empty>
                                <EmptyHeader>
                                    <EmptyMedia variant="icon">
                                        <FolderOpenIcon />
                                    </EmptyMedia>
                                    <EmptyTitle>No files yet</EmptyTitle>
                                    <EmptyDescription>Your latest uploads will appear here.</EmptyDescription>
                                </EmptyHeader>
                            </Empty>
                        ) : (
                            <Table aria-labelledby="recent-files">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead scope="col" className="w-full">
                                            File name
                                        </TableHead>
                                        <TableHead scope="col" className="hidden text-right @md:table-cell">
                                            Size
                                        </TableHead>
                                        <TableHead scope="col" className="hidden text-right @xl:table-cell">
                                            Uploaded
                                        </TableHead>
                                        <TableHead scope="col" className="text-right">
                                            Visibility
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {recentFiles.map((file) => (
                                        <TableRow key={file.id}>
                                            <TableCell className="whitespace-normal wrap-anywhere">
                                                <div className="flex items-center gap-2.5">
                                                    <FileTypeIcon name={file.name} mimeType={file.mime_type} />
                                                    <div className="flex min-w-0 flex-col items-start gap-0.5">
                                                        <FileOpen
                                                            file={file}
                                                            className="font-medium"
                                                            onDeleted={() =>
                                                                router.reload({ only: ['stats', 'recent_files'] })
                                                            }
                                                        />
                                                        <span className="text-xs tabular-nums text-muted-foreground @md:hidden">
                                                            {formatBytes(file.size)}
                                                        </span>
                                                    </div>
                                                </div>
                                            </TableCell>
                                            <TableCell className="hidden text-right tabular-nums text-muted-foreground @md:table-cell">
                                                {formatBytes(file.size)}
                                            </TableCell>
                                            <TableCell className="hidden text-right text-muted-foreground @xl:table-cell">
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
