import { Head } from '@inertiajs/react';

import { Brand } from '@/components/brand';
import { ButtonLink } from '@/components/button-link';

interface Props {
    error: {
        status: number;
        message: string;
    };
}

export default function Error({ error }: Props) {
    return (
        <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-5 py-5 sm:px-8">
            <Head title={String(error.status)} />
            <header>
                <Brand />
            </header>
            <main className="grid grow place-items-center py-16">
                <div className="flex flex-col items-center gap-4 text-center">
                    <h1 className="text-6xl font-semibold tracking-tight">{error.status}</h1>
                    <p className="text-muted-foreground">{error.message}</p>
                    <ButtonLink href="/" variant="outline">
                        Back to home
                    </ButtonLink>
                </div>
            </main>
        </div>
    );
}
