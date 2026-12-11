import { Head } from '@inertiajs/react';
import { ArrowUpRightIcon, UploadIcon } from 'lucide-react';

import { type LibraryStats, LibraryStatCards } from '@/components/library-stat-cards';
import { ButtonLink } from '@/components/button-link';
import AppLayout from '@/layouts/app-layout';

export default function Dashboard({ stats, quota_bytes }: { stats: LibraryStats; quota_bytes: number | null }) {
    return (
        <AppLayout>
            <Head title="Dashboard" />
            <div className="flex flex-col gap-8">
                <header className="flex flex-wrap items-end justify-between gap-4">
                    <div className="flex flex-col gap-2">
                        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Your library</h1>
                        <p className="text-muted-foreground">Storage and sharing activity for your account.</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <ButtonLink variant="outline" href="/settings">
                            Account settings
                            <ArrowUpRightIcon data-icon="inline-end" />
                        </ButtonLink>
                        <ButtonLink href="/">
                            <UploadIcon data-icon="inline-start" />
                            Upload files
                        </ButtonLink>
                    </div>
                </header>
                <LibraryStatCards stats={stats} quotaBytes={quota_bytes} />
            </div>
        </AppLayout>
    );
}
