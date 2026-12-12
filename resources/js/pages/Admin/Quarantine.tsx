import { Head } from '@inertiajs/react';

import { QuarantinedUploads } from '@/components/quarantined-uploads';
import AppLayout from '@/layouts/app-layout';

export default function Quarantine({ endpoint = '/admin/quarantine' }: { endpoint?: string }) {
    return (
        <AppLayout>
            <Head title="Quarantine" />
            <header className="flex flex-col gap-2">
                <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Quarantine</h1>
                <p className="text-muted-foreground">Review guest uploads before adding them to your files.</p>
            </header>
            <QuarantinedUploads endpoint={endpoint} />
        </AppLayout>
    );
}
