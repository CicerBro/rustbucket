import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';

import { errorMessage, type ItemPage } from '@/components/library/items';
import { Button } from '@/components/ui/button';
import { requestJson } from '@/lib/api';

export function useManagerPage<T>(path: string | null, revision: number) {
    const [result, setResult] = useState<{ path: string; revision: number; page?: ItemPage<T>; error?: string }>();

    useEffect(() => {
        if (!path) return;

        let active = true;
        const timer = window.setTimeout(() => {
            void requestJson<ItemPage<T>>(path).then(
                (page) => {
                    if (active) setResult({ path, revision, page });
                },
                (failure: unknown) => {
                    if (active) setResult({ path, revision, error: errorMessage(failure) });
                },
            );
        }, 180);
        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [path, revision]);

    return result?.path === path && result.revision === revision ? result : undefined;
}

export function ManagerPagination({
    page,
    label,
    onChange,
}: {
    page?: Pick<ItemPage, 'current_page' | 'last_page'>;
    label: string;
    onChange: (page: number) => void;
}) {
    if (!page || (page.last_page <= 1 && page.current_page <= 1)) return null;

    return (
        <nav className="flex items-center gap-1" aria-label={`${label} pagination`}>
            <span className="mr-1 whitespace-nowrap">
                {page.current_page <= page.last_page ? `${label} ${page.current_page} of ${page.last_page}` : label}
            </span>
            <Button
                variant="outline"
                size="icon-sm"
                aria-label={`Previous ${label.toLowerCase()} page`}
                disabled={page.current_page <= 1}
                onClick={() => onChange(page.current_page - 1)}
            >
                <ChevronLeft />
            </Button>
            <Button
                variant="outline"
                size="icon-sm"
                aria-label={`Next ${label.toLowerCase()} page`}
                disabled={page.current_page >= page.last_page}
                onClick={() => onChange(page.current_page + 1)}
            >
                <ChevronRight />
            </Button>
        </nav>
    );
}
