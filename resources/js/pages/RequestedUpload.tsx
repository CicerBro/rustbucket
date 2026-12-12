import { Head, router, usePage } from '@inertiajs/react';
import { CircleAlert, HardDrive } from 'lucide-react';
import { useCallback, useState } from 'react';

import { Brand } from '@/components/brand';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
                    <Alert role="status">
                        <HardDrive />
                        <AlertDescription>{formatBytes(remainingBytes)} remaining across all files.</AlertDescription>
                    </Alert>
                )}
                {!available && (
                    <Alert role="status">
                        <CircleAlert />
                        <AlertTitle>Upload limit reached</AlertTitle>
                        <AlertDescription>Ask the recipient for a new link.</AlertDescription>
                    </Alert>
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
