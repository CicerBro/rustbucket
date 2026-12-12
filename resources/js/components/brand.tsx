import { Head, Link, usePage } from '@inertiajs/react';

import type { AuthProps } from '@/lib/auth';

export function Brand() {
    const { brand, name } = usePage<AuthProps>().props;

    return (
        <Link
            href="/"
            className="inline-flex min-w-0 items-center gap-2.5 rounded-lg font-heading text-lg font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4"
        >
            <Head>
                <link head-key="favicon" rel="icon" href={brand?.favicon_url ?? '/favicon.svg'} />
            </Head>
            <img
                src={brand?.logo_url ?? '/favicon.svg'}
                alt=""
                width={36}
                height={36}
                className="size-9 shrink-0 object-contain"
            />
            <span className="truncate">{name ?? 'Rustbucket'}</span>
        </Link>
    );
}
