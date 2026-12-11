import { Link } from '@inertiajs/react';

export function Brand() {
    return (
        <Link
            href="/"
            className="inline-flex items-center gap-2.5 rounded-lg font-heading text-lg font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4"
        >
            <img src="/favicon.svg" alt="" width={36} height={36} className="size-9 shrink-0" />
            Rustbucket
        </Link>
    );
}
