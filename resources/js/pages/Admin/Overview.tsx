import { Head } from '@inertiajs/react';
import { SettingsIcon } from 'lucide-react';

import { type LibraryStats, LibraryStatCards } from '@/components/library-stat-cards';
import { ButtonLink } from '@/components/button-link';
import AppLayout from '@/layouts/app-layout';

export default function AdminOverview({ stats }: { stats: LibraryStats & { users: number } }) {
    return (
        <AppLayout>
            <Head title="Admin overview" />
            <div className="flex flex-col gap-8">
                <header className="flex flex-wrap items-end justify-between gap-4">
                    <div className="flex flex-col gap-2">
                        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
                            Admin overview
                        </h1>
                        <p className="text-muted-foreground">Storage, content, and users across this instance.</p>
                    </div>
                    <ButtonLink variant="outline" href="/admin/settings">
                        <SettingsIcon data-icon="inline-start" />
                        Admin settings
                    </ButtonLink>
                </header>
                <LibraryStatCards stats={stats} users={stats.users} />
            </div>
        </AppLayout>
    );
}
