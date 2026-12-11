import { Head, usePage } from '@inertiajs/react';

import { SecuritySettings } from '@/components/settings/security-settings';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import AppLayout from '@/layouts/app-layout';
import type { AuthProps } from '@/lib/auth';

type SettingsProps = AuthProps & { passkeys_enabled: boolean };

export default function Settings() {
    const { auth, passkeys_enabled } = usePage<SettingsProps>().props;

    if (!auth.user) return null;

    return (
        <AppLayout>
            <Head title="Account settings" />
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
                <header className="flex flex-col gap-2">
                    <h1 className="font-heading text-3xl font-semibold tracking-tight">Account settings</h1>
                    <p className="text-sm text-muted-foreground">Manage your sign-in methods and API access.</p>
                </header>
                <Card>
                    <CardHeader>
                        <CardTitle role="heading" aria-level={2}>
                            Profile
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <dl className="grid gap-4 text-sm sm:grid-cols-2">
                            <div>
                                <dt className="text-muted-foreground">Name</dt>
                                <dd className="mt-1 break-words font-medium">{auth.user.name}</dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="text-muted-foreground">Email</dt>
                                <dd className="mt-1 break-words font-medium">{auth.user.email}</dd>
                            </div>
                        </dl>
                    </CardContent>
                </Card>
                <SecuritySettings passkeysEnabled={passkeys_enabled} />
            </div>
        </AppLayout>
    );
}
