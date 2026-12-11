import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/api';
import { cn } from '@/lib/utils';
import { collections, type Collection, type Language, type LibraryItem, type SnippetDetail } from './items';

const SnippetCodeEditor = lazy(() => import('./snippet-code-editor'));
const snippetContentId = 'library-snippet-content';

type EditorProps = {
    collection: Collection;
    item: LibraryItem | null;
    close: () => void;
    onSaved: () => void;
};

export function ItemEditor({ collection, item, close, onSaved }: EditorProps) {
    const [loading, setLoading] = useState<{ languages: Language[]; snippet: SnippetDetail | null; error?: string }>();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<unknown>(null);
    const [contentRequired, setContentRequired] = useState(false);
    const [isPublic, setIsPublic] = useState(item && 'is_public' in item ? item.is_public : false);
    const [language, setLanguage] = useState(item && 'language' in item ? item.language : 'text');
    const itemId = item?.id;
    const { singular } = collections[collection];
    const clearContentRequired = useCallback(() => setContentRequired(false), []);

    useEffect(() => {
        if (collection !== 'snippets') return;

        let active = true;
        void Promise.all([
            requestJson<Language[]>('/library/snippets/languages'),
            itemId ? requestJson<SnippetDetail>(`/library/snippets/${itemId}`) : Promise.resolve(null),
        ]).then(
            ([languages, snippet]) => {
                if (active) setLoading({ languages, snippet });
            },
            (error: unknown) => {
                if (active) setLoading({ languages: [], snippet: null, error: errorMessage(error) });
            },
        );
        return () => {
            active = false;
        };
    }, [collection, itemId]);

    function fieldError(name: string) {
        const field = error instanceof ApiError ? error.fields[name] : undefined;
        return field?.join(' ');
    }

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving) return;

        const formData = new FormData(event.currentTarget);
        const text = (name: string) => {
            const value = formData.get(name);
            return typeof value === 'string' ? value : '';
        };
        let body: Record<string, string | boolean | null>;

        if (collection === 'files') {
            body = { name: text('name'), is_public: isPublic };
        } else if (collection === 'snippets') {
            const content = text('content');
            if (!content) {
                setContentRequired(true);
                document.getElementById(snippetContentId)?.focus();
                return;
            }

            body = {
                title: text('title'),
                language,
                is_public: isPublic,
            };
            const stored = loading?.snippet?.content;
            if (stored === undefined || content.replace(/\r\n?/g, '\n') !== stored.replace(/\r\n?/g, '\n')) {
                body.content = content;
            }
        } else {
            const expiration = text('expires_at');
            const identifier = text('identifier').trim();
            const existing = item && 'expires_at' in item ? localDateTime(item.expires_at) : '';
            body = { destination: text('destination') };
            if (expiration !== existing) body.expires_at = expiration ? new Date(expiration).toISOString() : null;
            if (!item && identifier) body.identifier = identifier;
        }

        setSaving(true);
        setError(null);
        try {
            const endpoint = `/library/${collection}${item ? `/${item.id}` : ''}`;
            await requestJson<LibraryItem>(endpoint, { method: item ? 'PATCH' : 'POST', body });
            onSaved();
        } catch (failure) {
            setError(failure);
        } finally {
            setSaving(false);
        }
    }

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open && !saving) close();
            }}
        >
            <DialogContent
                className={cn(
                    'max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain',
                    collection === 'snippets' && 'w-[calc(100%-2rem)] sm:max-w-4xl xl:max-w-6xl',
                )}
                showCloseButton={!saving}
            >
                <DialogHeader>
                    <DialogTitle>{item ? `Edit ${singular}` : `New ${singular}`}</DialogTitle>
                    <DialogDescription>
                        {collection === 'short-links'
                            ? 'Anyone with the short link can follow it.'
                            : 'Sharing gives anyone with the link access.'}
                    </DialogDescription>
                </DialogHeader>

                {collection === 'snippets' && !loading ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                        <Spinner /> Loading snippet editor…
                    </div>
                ) : loading?.error ? (
                    <Alert variant="destructive">
                        <AlertDescription>{loading.error}</AlertDescription>
                    </Alert>
                ) : (
                    <form className="flex flex-col gap-5" onSubmit={(event) => void save(event)}>
                        <FieldGroup>
                            {collection === 'files' && item && 'name' in item && (
                                <Field data-invalid={Boolean(fieldError('name'))}>
                                    <FieldLabel htmlFor="library-file-name">Filename</FieldLabel>
                                    <Input
                                        id="library-file-name"
                                        name="name"
                                        defaultValue={item.name}
                                        maxLength={255}
                                        required
                                        aria-invalid={Boolean(fieldError('name'))}
                                        aria-describedby={fieldError('name') ? 'library-file-error' : undefined}
                                    />
                                    {fieldError('name') && (
                                        <FieldError id="library-file-error">{fieldError('name')}</FieldError>
                                    )}
                                </Field>
                            )}
                            {collection === 'snippets' && (
                                <>
                                    <Field data-invalid={Boolean(fieldError('title'))}>
                                        <FieldLabel htmlFor="library-snippet-title">Title</FieldLabel>
                                        <Input
                                            id="library-snippet-title"
                                            name="title"
                                            defaultValue={loading?.snippet?.title}
                                            maxLength={255}
                                            required
                                            aria-invalid={Boolean(fieldError('title'))}
                                            aria-describedby={fieldError('title') ? 'library-title-error' : undefined}
                                        />
                                        {fieldError('title') && (
                                            <FieldError id="library-title-error">{fieldError('title')}</FieldError>
                                        )}
                                    </Field>
                                    <Field data-invalid={Boolean(fieldError('language'))}>
                                        <FieldLabel htmlFor="library-snippet-language">Language</FieldLabel>
                                        <Select
                                            items={loading?.languages.map((option) => ({
                                                value: option.token,
                                                label: option.name,
                                            }))}
                                            value={language}
                                            onValueChange={(value) => {
                                                if (typeof value === 'string') setLanguage(value);
                                            }}
                                        >
                                            <SelectTrigger
                                                id="library-snippet-language"
                                                aria-invalid={Boolean(fieldError('language'))}
                                                aria-describedby={
                                                    fieldError('language') ? 'library-language-error' : undefined
                                                }
                                                className="w-full"
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    {loading?.languages.map((option) => (
                                                        <SelectItem key={option.token} value={option.token}>
                                                            {option.name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                        {fieldError('language') && (
                                            <FieldError id="library-language-error">
                                                {fieldError('language')}
                                            </FieldError>
                                        )}
                                    </Field>
                                    <Suspense fallback={<Spinner />}>
                                        <SnippetCodeEditor
                                            id={snippetContentId}
                                            defaultValue={loading?.snippet?.content ?? ''}
                                            language={loading?.languages.find((option) => option.token === language)}
                                            error={contentRequired ? 'Enter source code.' : fieldError('content')}
                                            onChange={clearContentRequired}
                                        />
                                    </Suspense>
                                </>
                            )}
                            {collection === 'short-links' && (
                                <>
                                    <Field data-invalid={Boolean(fieldError('destination'))}>
                                        <FieldLabel htmlFor="library-link-destination">Destination URL</FieldLabel>
                                        <Input
                                            id="library-link-destination"
                                            name="destination"
                                            type="url"
                                            placeholder="https://example.com"
                                            defaultValue={item && 'destination' in item ? item.destination : undefined}
                                            maxLength={2048}
                                            required
                                            aria-invalid={Boolean(fieldError('destination'))}
                                            aria-describedby={
                                                fieldError('destination') ? 'library-destination-error' : undefined
                                            }
                                        />
                                        {fieldError('destination') && (
                                            <FieldError id="library-destination-error">
                                                {fieldError('destination')}
                                            </FieldError>
                                        )}
                                    </Field>
                                    {!item && (
                                        <Field data-invalid={Boolean(fieldError('identifier'))}>
                                            <FieldLabel htmlFor="library-link-alias">Alias (optional)</FieldLabel>
                                            <Input
                                                id="library-link-alias"
                                                name="identifier"
                                                maxLength={64}
                                                aria-invalid={Boolean(fieldError('identifier'))}
                                                aria-describedby={
                                                    fieldError('identifier') ? 'library-alias-error' : undefined
                                                }
                                            />
                                            {fieldError('identifier') && (
                                                <FieldError id="library-alias-error">
                                                    {fieldError('identifier')}
                                                </FieldError>
                                            )}
                                        </Field>
                                    )}
                                    <Field data-invalid={Boolean(fieldError('expires_at'))}>
                                        <FieldLabel htmlFor="library-link-expiry">
                                            Expires (optional, local time)
                                        </FieldLabel>
                                        <Input
                                            id="library-link-expiry"
                                            name="expires_at"
                                            type="datetime-local"
                                            defaultValue={
                                                item && 'expires_at' in item ? localDateTime(item.expires_at) : ''
                                            }
                                            aria-invalid={Boolean(fieldError('expires_at'))}
                                            aria-describedby={
                                                fieldError('expires_at') ? 'library-expiry-error' : undefined
                                            }
                                        />
                                        {fieldError('expires_at') && (
                                            <FieldError id="library-expiry-error">
                                                {fieldError('expires_at')}
                                            </FieldError>
                                        )}
                                    </Field>
                                </>
                            )}
                            {collection !== 'short-links' && (
                                <Field orientation="horizontal">
                                    <Checkbox
                                        id="library-item-public"
                                        checked={isPublic}
                                        onCheckedChange={setIsPublic}
                                    />
                                    <FieldLabel htmlFor="library-item-public">Share via public link</FieldLabel>
                                </Field>
                            )}
                        </FieldGroup>
                        {error !== null && (
                            <Alert variant="destructive">
                                <AlertDescription>{errorMessage(error)}</AlertDescription>
                            </Alert>
                        )}
                        <DialogFooter>
                            <DialogClose render={<Button type="button" variant="outline" disabled={saving} />}>
                                Cancel
                            </DialogClose>
                            <Button type="submit" disabled={saving}>
                                {saving && <Spinner data-icon="inline-start" />}
                                {item ? 'Save changes' : `Create ${singular}`}
                            </Button>
                        </DialogFooter>
                    </form>
                )}
            </DialogContent>
        </Dialog>
    );
}

export function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

function localDateTime(timestamp: string | null) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    if (!Number.isFinite(date.getTime())) return '';
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return localDate.toISOString().slice(0, 16);
}
