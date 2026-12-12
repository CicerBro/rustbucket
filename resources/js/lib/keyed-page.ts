export type KeyedPage<T> = { key: object } & ({ page: T; error?: undefined } | { page?: undefined; error: string });

export function currentPageResult<T>(result: KeyedPage<T> | undefined, key: object) {
    return result?.key === key ? result : undefined;
}

export function requestPage<T>(
    key: object,
    load: (signal: AbortSignal) => Promise<T>,
    accept: (result: KeyedPage<T>) => void,
    describeError: (failure: unknown) => string,
    debounce: number,
) {
    const controller = new AbortController();
    const { signal } = controller;

    async function run() {
        try {
            const page = await load(signal);
            if (!signal.aborted) accept({ key, page });
        } catch (failure) {
            if (!signal.aborted) accept({ key, error: describeError(failure) });
        }
    }

    const timer = debounce > 0 ? setTimeout(run, debounce) : undefined;
    if (timer === undefined) void run();

    return () => {
        clearTimeout(timer);
        controller.abort();
    };
}
