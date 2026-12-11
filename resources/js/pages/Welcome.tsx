import { Head, usePage } from '@inertiajs/react';
import { Archive, ArrowUpRight, GitFork, LogIn } from 'lucide-react';

import { Brand } from '@/components/brand';
import { ButtonLink } from '@/components/button-link';
import { buttonVariants } from '@/components/ui/button';
import { UploadBox } from '@/components/upload-box';
import type { AuthProps } from '@/lib/auth';

interface Props {
    repository_url: string | null;
    max_file_bytes: number;
}

export default function Welcome({ repository_url: repositoryUrl, max_file_bytes: maxFileBytes }: Props) {
    const { user } = usePage<AuthProps>().props.auth;

    return (
        <div className="flex min-h-dvh flex-col">
            <Head title="Rustbucket" />
            <header className="border-b bg-card">
                <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
                    <Brand />
                    {user ? (
                        <ButtonLink variant="outline" href={user.is_admin ? '/admin' : '/dashboard'}>
                            {user.is_admin ? 'Admin' : 'Dashboard'} <ArrowUpRight data-icon="inline-end" />
                        </ButtonLink>
                    ) : (
                        <ButtonLink href="/login">
                            <LogIn data-icon="inline-start" /> Sign in
                        </ButtonLink>
                    )}
                </div>
            </header>
            {user ? (
                <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-7 px-5 py-12 sm:px-8 sm:py-18">
                    <div className="flex flex-col gap-2">
                        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Upload files</h1>
                        <p className="text-sm text-muted-foreground sm:text-base">
                            Add files to your Rustbucket library.
                        </p>
                    </div>
                    <UploadBox maxFileBytes={maxFileBytes} />
                </main>
            ) : (
                <main className="vault-grid grid min-h-[65vh] flex-1 place-items-center px-5 py-14">
                    <div className="flex max-w-lg flex-col items-center gap-5 rounded-2xl bg-background px-6 py-9 text-center sm:px-12">
                        <div className="grid size-16 place-items-center rounded-2xl border bg-card text-primary shadow-sm">
                            <Archive className="size-7" aria-hidden="true" />
                        </div>
                        <h1 className="text-5xl font-semibold tracking-tight sm:text-7xl">Rustbucket</h1>
                        <p className="text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
                            A private library for files, code snippets, and short links.
                        </p>
                        {repositoryUrl && (
                            <a href={repositoryUrl} className={buttonVariants({ variant: 'outline' })}>
                                <GitFork data-icon="inline-start" /> Source repository{' '}
                                <ArrowUpRight data-icon="inline-end" />
                            </a>
                        )}
                    </div>
                </main>
            )}
            <footer className="border-t bg-card">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 text-xs text-muted-foreground sm:px-8">
                    <span>Rustbucket</span>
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
