import { router, usePage } from '@inertiajs/react';
import { Archive, ChartNoAxesColumn, LogOut, Settings, Shield, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Brand } from '@/components/brand';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ButtonLink } from '@/components/button-link';
import { Button } from '@/components/ui/button';
import { requestJson } from '@/lib/api';
import type { AuthProps } from '@/lib/auth';

const personalLinks = [
    { href: '/dashboard', label: 'Overview', icon: ChartNoAxesColumn },
    { href: '/dashboard/library', label: 'Library', icon: Archive },
    { href: '/settings', label: 'Settings', icon: Settings },
];

const adminLinks = [
    { href: '/admin', label: 'Overview', icon: Shield },
    { href: '/admin/settings', label: 'Users & settings', icon: Users },
];

export default function AppLayout({ children }: { children: ReactNode }) {
    const { props, url } = usePage<AuthProps>();
    const user = props.auth.user;
    const path = url.split('?')[0];
    const isAdminArea = path === '/admin' || path.startsWith('/admin/');
    const links = isAdminArea ? adminLinks : personalLinks;
    const [signingOut, setSigningOut] = useState(false);
    const [error, setError] = useState('');

    async function signOut() {
        setSigningOut(true);
        setError('');
        try {
            await requestJson('/logout', { method: 'POST' });
            router.visit('/', { replace: true });
        } catch {
            setError('Could not sign out. Please try again.');
        } finally {
            setSigningOut(false);
        }
    }

    return (
        <div className="min-h-dvh">
            <header className="border-b bg-card">
                <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
                    <Brand />
                    <div className="flex items-center gap-2">
                        {user?.is_admin && (
                            <ButtonLink variant="outline" href={isAdminArea ? '/dashboard' : '/admin'}>
                                {isAdminArea ? 'My workspace' : 'Admin'}
                            </ButtonLink>
                        )}
                        <Button variant="ghost" disabled={signingOut} onClick={() => void signOut()}>
                            <LogOut data-icon="inline-start" />
                            Sign out
                        </Button>
                    </div>
                </div>
            </header>
            <div className="mx-auto grid max-w-7xl gap-6 px-5 py-6 sm:px-8 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-9 lg:py-9">
                <aside className="flex min-w-0 flex-col gap-3">
                    <p className="px-2.5 text-xs font-medium text-muted-foreground">
                        {isAdminArea ? 'Administration' : 'My workspace'}
                    </p>
                    <nav
                        aria-label={isAdminArea ? 'Administration' : 'My workspace'}
                        className="flex flex-wrap gap-1 lg:flex-col"
                    >
                        {links.map(({ href, label, icon: Icon }) => (
                            <ButtonLink
                                key={href}
                                variant={path === href ? 'secondary' : 'ghost'}
                                href={href}
                                aria-current={path === href ? 'page' : undefined}
                                className="justify-start"
                            >
                                <Icon data-icon="inline-start" />
                                {label}
                            </ButtonLink>
                        ))}
                    </nav>
                </aside>
                <main id="main-content" className="flex min-w-0 flex-col gap-6">
                    {error && (
                        <Alert variant="destructive">
                            <AlertDescription>{error}</AlertDescription>
                        </Alert>
                    )}
                    {children}
                </main>
            </div>
        </div>
    );
}
