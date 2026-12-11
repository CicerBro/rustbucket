import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import {
    getDocument,
    GlobalWorkerOptions,
    type PDFDocumentProxy,
    type RenderTask,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

GlobalWorkerOptions.workerSrc = workerUrl;

export default function PdfPreview({ src, name }: { src: string; name: string }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [pdf, setPdf] = useState<PDFDocumentProxy>();
    const [loadFailed, setLoadFailed] = useState(false);
    const [page, setPage] = useState(1);
    const [rendered, setRendered] = useState<{ page: number; failed: boolean }>();

    useEffect(() => {
        const loading = getDocument({ url: src, enableXfa: false, useWasm: false });
        let open = true;

        void loading.promise.then(
            (document) => {
                if (open) setPdf(document);
            },
            () => {
                if (open) setLoadFailed(true);
            },
        );

        return () => {
            open = false;
            void loading.destroy().catch(() => undefined);
        };
    }, [src]);

    useEffect(() => {
        const target = canvas.current;
        if (!pdf || !target) return;

        let active = true;
        let render: RenderTask | undefined;

        async function draw(document: PDFDocumentProxy, element: HTMLCanvasElement) {
            const sheet = await document.getPage(page);
            if (!active) return;

            const dimensions = sheet.getViewport({ scale: 1 });
            const fittedWidth = Math.min(window.innerWidth * 0.79, 960);
            const fittedHeight = Math.min(window.innerHeight * 0.61, 960);
            const scale = Math.min(fittedWidth / dimensions.width, fittedHeight / dimensions.height);
            const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
            const viewport = sheet.getViewport({ scale: scale * pixelRatio });
            element.width = Math.ceil(viewport.width);
            element.height = Math.ceil(viewport.height);
            element.style.width = `${Math.ceil(viewport.width / pixelRatio)}px`;

            render = sheet.render({ canvas: element, viewport });
            await render.promise;
            if (active) setRendered({ page, failed: false });
        }

        void draw(pdf, target).catch(() => {
            if (active) setRendered({ page, failed: true });
        });

        return () => {
            active = false;
            render?.cancel();
        };
    }, [page, pdf]);

    const failed = loadFailed || (rendered?.page === page && rendered.failed);
    const ready = rendered?.page === page && !rendered.failed;

    return (
        <div className="flex min-w-0 flex-col items-center">
            {pdf && (
                <nav
                    aria-label="PDF pages"
                    className="flex w-full items-center justify-center gap-2 border-b bg-card px-2 py-1"
                >
                    {pdf.numPages > 1 && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setPage((current) => Math.max(1, current - 1))}
                            disabled={page === 1}
                            focusableWhenDisabled
                            aria-label="Previous page"
                        >
                            <ChevronLeftIcon aria-hidden="true" />
                        </Button>
                    )}
                    <span className="text-sm tabular-nums" aria-live="polite">
                        Page {page} of {pdf.numPages}
                    </span>
                    {pdf.numPages > 1 && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setPage((current) => Math.min(pdf.numPages, current + 1))}
                            disabled={page === pdf.numPages}
                            focusableWhenDisabled
                            aria-label="Next page"
                        >
                            <ChevronRightIcon aria-hidden="true" />
                        </Button>
                    )}
                </nav>
            )}
            {failed ? (
                <div className="p-4">
                    <Alert>
                        <AlertDescription>Could not preview this PDF. You can still download it.</AlertDescription>
                    </Alert>
                </div>
            ) : (
                !ready && (
                    <div role="status" className="flex min-h-32 items-center gap-2 px-4 text-muted-foreground">
                        <Spinner aria-hidden="true" /> Loading PDF page…
                    </div>
                )
            )}
            <canvas
                ref={canvas}
                key={page}
                role="img"
                aria-label={`Page ${page} of ${name}`}
                hidden={!ready || failed}
                className="h-auto max-h-[61dvh] max-w-full object-contain"
            />
        </div>
    );
}
