import { FileIcon, HardDriveIcon, LinkIcon, SquareCodeIcon, UsersIcon } from 'lucide-react';

import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatBytes } from '@/lib/format-bytes';

export type LibraryStats = {
    storage_bytes: number;
    pending_deletions: number;
    files: number;
    snippets: number;
    short_links: number;
};

const counts = new Intl.NumberFormat('en');

export function LibraryStatCards({
    stats,
    quotaBytes,
    users,
}: {
    stats: LibraryStats;
    quotaBytes?: number | null;
    users?: number;
}) {
    const metrics = [
        {
            label: 'Storage used',
            value: formatBytes(stats.storage_bytes),
            icon: HardDriveIcon,
            detail: quotaBytes == null ? null : `of ${formatBytes(quotaBytes)} quota`,
        },
        {
            label: 'Files',
            value: counts.format(stats.files),
            icon: FileIcon,
            detail:
                stats.pending_deletions > 0
                    ? `${counts.format(stats.pending_deletions)} pending deletion and still using storage`
                    : null,
        },
        { label: 'Snippets', value: counts.format(stats.snippets), icon: SquareCodeIcon },
        { label: 'Short links', value: counts.format(stats.short_links), icon: LinkIcon },
    ];

    if (users !== undefined) {
        metrics.push({ label: 'Users', value: counts.format(users), icon: UsersIcon });
    }

    return (
        <section
            aria-label="Library statistics"
            className="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]"
        >
            {metrics.map(({ label, value, icon: Icon, detail }) => (
                <Card key={label} size="sm">
                    <CardHeader className="items-center gap-2">
                        <CardTitle className="text-sm">{label}</CardTitle>
                        <CardAction className="grid size-8 place-items-center rounded-lg border border-primary/12 bg-primary/8">
                            <Icon className="size-4 text-foreground" aria-hidden="true" />
                        </CardAction>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-1">
                        <p className="font-heading text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                            {value}
                        </p>
                        {detail && <CardDescription>{detail}</CardDescription>}
                    </CardContent>
                </Card>
            ))}
        </section>
    );
}
