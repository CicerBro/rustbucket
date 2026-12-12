import { Head } from '@inertiajs/react';
import { DatabaseIcon, FileUpIcon, HardDriveIcon } from 'lucide-react';

import { type InstanceSettings, InstanceSettingsEditor } from '@/components/admin/instance-settings';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import AppLayout from '@/layouts/app-layout';
import { formatBytes } from '@/lib/format-bytes';

type SettingsProps = {
    max_file_bytes: number;
    settings: InstanceSettings;
    storage_driver: string;
    database_driver: string;
};

const storageNames: Record<string, string> = {
    local: 'Local disk',
    s3: 'S3 compatible',
    laravel_cloud: 'Laravel Cloud',
    read_through: 'Read-through',
    unconfigured: 'Unconfigured',
};

export default function AdminSettings({ max_file_bytes, settings, storage_driver, database_driver }: SettingsProps) {
    const configuration = [
        { label: 'Storage backend', value: storageNames[storage_driver] ?? storage_driver, icon: HardDriveIcon },
        { label: 'Database', value: database_driver === 'sqlite' ? 'SQLite' : database_driver, icon: DatabaseIcon },
        { label: 'Maximum file size', value: formatBytes(max_file_bytes), icon: FileUpIcon },
    ];

    return (
        <AppLayout>
            <Head title="Admin settings" />
            <div className="flex flex-col gap-8">
                <header className="flex flex-col gap-2">
                    <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Admin settings</h1>
                </header>
                <InstanceSettingsEditor settings={settings} />
                <Card>
                    <CardHeader>
                        <CardTitle>Server configuration</CardTitle>
                        <CardDescription>Storage and database settings from your server configuration.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <dl className="grid gap-3 sm:grid-cols-3">
                            {configuration.map(({ label, value, icon: Icon }) => (
                                <div
                                    key={label}
                                    className="flex min-w-0 flex-col gap-1.5 rounded-lg border bg-muted/40 p-3"
                                >
                                    <dt className="flex items-center gap-2 text-muted-foreground">
                                        <Icon className="size-4 shrink-0" aria-hidden="true" /> {label}
                                    </dt>
                                    <dd className="font-medium wrap-anywhere">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}
