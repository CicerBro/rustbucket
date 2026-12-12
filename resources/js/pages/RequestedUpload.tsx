import { Head, router, usePage } from '@inertiajs/react';
import { useCallback, useState } from 'react';

import { Brand } from '@/components/brand';
import { UploadBox } from '@/components/upload-box';
import { formatBytes } from '@/lib/format-bytes';

interface Props {
    max_file_bytes: number;
    remaining_bytes: number | null;
    available: boolean;
}

export default function RequestedUpload({
    max_file_bytes: maxFileBytes,
    remaining_bytes: remainingBytes,
    available,
}: Props) {
    const { url } = usePage();
    const [hasReceipt, setHasReceipt] = useState(false);
    const refreshCapacity = useCallback(() => {
        setHasReceipt(true);
        router.reload({ only: ['available', 'remaining_bytes'] });
    }, []);

    return (
        <div className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-10 px-5 py-5 sm:px-8">
            <Head title="Send files">
                <meta name="robots" content="noindex, nofollow" />
                <meta name="referrer" content="no-referrer" />
            </Head>
            <header>
                <Brand />
            </header>
            <main className="flex flex-col gap-5">
                <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">Send files</h1>
                {available && remainingBytes != null && (
                    <p className="text-sm text-muted-foreground" role="status">
                        {formatBytes(remainingBytes)} remaining across all files.
                    </p>
                )}
                {!available && (
                    <p className="text-muted-foreground" role="status">
                        This link has reached its upload limit. Ask the recipient for a new link.
                    </p>
                )}
                {(available || hasReceipt) && (
                    <UploadBox
                        maxFileBytes={maxFileBytes}
                        remainingBytes={remainingBytes}
                        acceptingFiles={available}
                        requestUrl={url}
                        showFilesLink={false}
                        onUploaded={refreshCapacity}
                    />
                )}
            </main>
        </div>
    );
}
