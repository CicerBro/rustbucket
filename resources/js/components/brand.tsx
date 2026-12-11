import { Link } from '@inertiajs/react';
import { Archive } from 'lucide-react';

export function Brand() {
    return (
        <Link
            href="/"
            className="inline-flex items-center gap-2.5 rounded-lg font-heading text-lg font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4"
        >
            <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Archive className="size-4.5" aria-hidden="true" />
            </span>
            Rustbucket
        </Link>
    );
}
