import { router, usePage } from '@inertiajs/react';
import {
    BookOpen,
    ChartNoAxesColumn,
    CloudUpload,
    Code,
    Files,
    Images,
    Inbox,
    Link2,
    LogOut,
    Settings,
    Shield,
    Users,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { AppearanceMenu } from '@/components/appearance-menu';
import { Brand } from '@/components/brand';
import { ButtonLink } from '@/components/button-link';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { requestJson } from '@/lib/api';
import type { AuthProps } from '@/lib/auth';

const workspace = {
    label: 'Workspace',
    links: [
        { href: '/dashboard', label: 'Overview', icon: ChartNoAxesColumn },
        { href: '/dashboard/files', label: 'Files', icon: Files },
        { href: '/dashboard/gallery', label: 'Gallery', icon: Images },
        { href: '/dashboard/snippets', label: 'Snippets', icon: Code },
        { href: '/dashboard/short-links', label: 'Short links', icon: Link2 },
        { href: '/dashboard/upload-requests', label: 'Guest Uploads', icon: CloudUpload },
        { href: '/settings', label: 'Account settings', icon: Settings },
    ],
};

const administration = {
    label: 'Administration',
    links: [
        { href: '/admin', label: 'Admin overview', icon: Shield },
        { href: '/admin/quarantine', label: 'Quarantine', icon: Inbox },
        { href: '/admin/users', label: 'Users', icon: Users },
        { href: '/admin/settings', label: 'Settings', icon: Settings },
    ],
};

export default function AppLayout({ children }: { children: ReactNode }) {
    const { props, url } = usePage<AuthProps>();
    const user = props.auth.user;
    const path = url.split(/[?#]/)[0];
    const groups = user?.is_admin ? [workspace, administration] : [workspace];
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
            <header className="border-b bg-sidebar">
                <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
                    <Brand />
                    <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-4">
                        {user && (
                            <ButtonLink href="/settings" variant="ghost" className="hidden max-w-56 min-w-0 sm:flex">
                                <span className="truncate">{user.name}</span>
                            </ButtonLink>
                        )}
                        <AppearanceMenu />
                        <Button variant="outline" disabled={signingOut} onClick={() => void signOut()}>
                            <LogOut data-icon="inline-start" />
                            Sign out
                        </Button>
                    </div>
                </div>
            </header>
            <div className="mx-auto grid max-w-[90rem] gap-6 px-5 py-6 sm:px-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-9 lg:py-8">
                <aside className="flex min-w-0 flex-col gap-5 rounded-xl border border-sidebar-border bg-sidebar p-3 text-sidebar-foreground lg:sticky lg:top-8 lg:self-start">
                    {groups.map(({ label, links }) => (
                        <nav key={label} aria-label={label} className="flex flex-col gap-2.5">
                            <p className="px-2.5 text-xs font-medium text-muted-foreground">{label}</p>
                            <div className="flex flex-wrap gap-1 lg:flex-col">
                                {links.map(({ href, label, icon: Icon }) => (
                                    <ButtonLink
                                        key={href}
                                        variant="ghost"
                                        href={href}
                                        aria-current={path === href ? 'page' : undefined}
                                        className="justify-start aria-[current=page]:bg-sidebar-primary/15 aria-[current=page]:text-sidebar-foreground"
                                    >
                                        <Icon data-icon="inline-start" />
                                        {label}
                                    </ButtonLink>
                                ))}
                            </div>
                        </nav>
                    ))}
                    <a
                        href="/docs"
                        className={buttonVariants({
                            variant: 'ghost',
                            className: 'self-start justify-start lg:self-stretch',
                        })}
                    >
                        <BookOpen data-icon="inline-start" />
                        API reference
                    </a>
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
