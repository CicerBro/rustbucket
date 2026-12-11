import { FileIcon, HardDriveIcon, LinkIcon, SquareCodeIcon, UsersIcon } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatBytes } from '@/lib/format-bytes';

export type LibraryStats = {
    storage_bytes: number;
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
        { label: 'Files', value: counts.format(stats.files), icon: FileIcon },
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
                <Card key={label}>
                    <CardHeader className="flex items-center justify-between gap-2">
                        <CardTitle>{label}</CardTitle>
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <p className="font-heading text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
                        {detail && <CardDescription className="mt-1">{detail}</CardDescription>}
                    </CardContent>
                </Card>
            ))}
        </section>
    );
}
