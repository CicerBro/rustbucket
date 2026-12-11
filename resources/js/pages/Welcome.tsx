import { Head, usePage } from '@inertiajs/react';
import { ArrowUpRight, GitFork, LogIn } from 'lucide-react';

import { Brand } from '@/components/brand';
import { ButtonLink } from '@/components/button-link';
import { GuestUploadBox } from '@/components/guest-upload-box';
import { buttonVariants } from '@/components/ui/button';
import { UploadBox } from '@/components/upload-box';
import type { AuthProps } from '@/lib/auth';

interface Props {
    repository_url: string | null;
    max_file_bytes: number;
}

export default function Welcome({ repository_url: repositoryUrl, max_file_bytes: maxFileBytes }: Props) {
    const {
        auth: { user },
        brand,
        name,
        registration_open: registrationOpen,
        guest_uploads_enabled: guestUploadsEnabled,
    } = usePage<AuthProps>().props;

    return (
        <div className="flex min-h-dvh flex-col">
            <Head title={name}>
                {!user && <link head-key="favicon" rel="icon" href={brand?.favicon_url ?? '/favicon.svg'} />}
            </Head>
            {user && (
                <header className="border-b bg-card">
                    <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
                        <Brand />
                        <ButtonLink variant="outline" href={user.is_admin ? '/admin' : '/dashboard'}>
                            {user.is_admin ? 'Admin' : 'Dashboard'} <ArrowUpRight data-icon="inline-end" />
                        </ButtonLink>
                    </div>
                </header>
            )}
            {user ? (
                <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-7 px-5 py-12 sm:px-8 sm:py-18">
                    <div className="flex flex-col gap-2">
                        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Upload files</h1>
                        <p className="text-sm text-muted-foreground sm:text-base">Add files to your library.</p>
                    </div>
                    <UploadBox maxFileBytes={maxFileBytes} />
                </main>
            ) : (
                <main className="vault-grid flex flex-1 flex-col items-center justify-center gap-6 px-5 py-14">
                    <div className="flex w-full max-w-lg flex-col items-center gap-5 rounded-2xl bg-background px-6 py-9 text-center sm:px-12">
                        <img
                            src={brand?.logo_url ?? '/favicon.svg'}
                            alt=""
                            width={64}
                            height={64}
                            className="size-16 object-contain"
                        />
                        <h1 className="text-4xl font-semibold [overflow-wrap:anywhere] tracking-tight sm:text-6xl">
                            {name}
                        </h1>
                        <p className="text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
                            A private library for files, code snippets, and short links.
                        </p>
                        <div className="flex flex-wrap justify-center gap-2">
                            <ButtonLink href="/login">
                                <LogIn data-icon="inline-start" /> Sign in
                            </ButtonLink>
                            {registrationOpen && (
                                <ButtonLink href="/register" variant="outline">
                                    Create an account
                                </ButtonLink>
                            )}
                            {repositoryUrl && (
                                <a href={repositoryUrl} className={buttonVariants({ variant: 'outline' })}>
                                    <GitFork data-icon="inline-start" /> Source repository
                                </a>
                            )}
                        </div>
                    </div>
                    {guestUploadsEnabled && (
                        <section
                            aria-labelledby="guest-upload"
                            className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border bg-card p-5 sm:p-6"
                        >
                            <div className="space-y-1">
                                <h2 id="guest-upload" className="text-lg font-semibold">
                                    Upload a file
                                </h2>
                                <p className="text-sm text-muted-foreground">
                                    An administrator will review your upload.
                                </p>
                            </div>
                            <GuestUploadBox maxFileBytes={maxFileBytes} />
                        </section>
                    )}
                </main>
            )}
            <footer className="border-t bg-card">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 text-xs text-muted-foreground sm:px-8">
                    <span>{name}</span>
                    <div className="flex flex-wrap items-center gap-4">
                        {user && repositoryUrl && (
                            <a className="hover:underline" href={repositoryUrl}>
                                Source repository
                            </a>
                        )}
                        <a className="hover:underline" href="/docs">
                            API reference
                        </a>
                    </div>
                </div>
            </footer>
        </div>
    );
}
