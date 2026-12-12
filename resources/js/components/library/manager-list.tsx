import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { errorMessage, type ItemPage } from '@/components/library/items';
import { Button } from '@/components/ui/button';
import { requestJson } from '@/lib/api';
import { currentPageResult, type KeyedPage, requestPage } from '@/lib/keyed-page';

export function useManagerPage<T>(path: string | null, revision: number, debounce = 0) {
    const key = useMemo(() => ({ path, revision, debounce }), [path, revision, debounce]);
    const [result, setResult] = useState<KeyedPage<ItemPage<T>>>();

    useEffect(() => {
        if (!key.path) return;
        const { path, debounce } = key;
        return requestPage(
            key,
            (signal) => requestJson<ItemPage<T>>(path, { signal }),
            setResult,
            errorMessage,
            debounce,
        );
    }, [key]);

    const visible = currentPageResult(result, key);
    if (!visible) return undefined;

    function updatePage(update: (page: ItemPage<T>) => ItemPage<T>) {
        setResult((result) => {
            const visible = currentPageResult(result, key);
            if (!visible?.page) return result;
            return { key, page: update(visible.page) };
        });
    }

    return { ...visible, updatePage };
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
