import { Combobox } from '@base-ui/react/combobox';
import { Check, ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { useManagerPage } from '@/components/library/manager-list';
import { mergeSelectedOptions, optionSearchPath, type NamedOption } from '@/components/library/selector-options';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export function SearchableSelect({
    endpoint,
    label,
    searchLabel,
    placeholder,
    value,
    onChange,
    id,
    className,
    defaultOption,
    excludeId,
    emptyMessage,
    disabled,
}: {
    endpoint: string;
    label: string;
    searchLabel: string;
    placeholder: string;
    value: NamedOption | null;
    onChange: (value: NamedOption | null) => void;
    id?: string;
    className?: string;
    defaultOption?: NamedOption;
    excludeId?: number;
    emptyMessage?: ReactNode;
    disabled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const result = useManagerPage<NamedOption>(open ? optionSearchPath(endpoint, search) : null, 0, 180);
    const matches = result?.page?.data.filter((option) => option.id !== excludeId) ?? [];
    const pinned = [defaultOption, value].filter((option) => option !== undefined && option !== null);
    const options = mergeSelectedOptions(pinned, matches);
    const selected = value ?? defaultOption ?? null;
    const message = selected?.name ?? placeholder;

    return (
        <Combobox.Root
            items={options}
            filter={null}
            value={selected}
            isItemEqualToValue={(option, current) => option.id === current.id}
            inputValue={search}
            onInputValueChange={setSearch}
            onValueChange={(option) => onChange(option?.id === defaultOption?.id ? null : option)}
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) setSearch('');
            }}
            disabled={disabled}
        >
            <Combobox.Trigger
                id={id}
                aria-label={`${label}: ${message}`}
                type="button"
                className={cn(
                    'flex h-8 items-center justify-between gap-1.5 rounded-2xl border border-transparent bg-input/50 px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50',
                    className,
                )}
            >
                <span className={cn('truncate', !selected && 'text-muted-foreground')}>{message}</span>
                <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </Combobox.Trigger>
            <Combobox.Portal>
                <Combobox.Positioner sideOffset={4} align="start" className="isolate z-50">
                    <Combobox.Popup className="flex max-h-(--available-height) w-(--anchor-width) min-w-48 flex-col rounded-2xl bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10">
                        <div className="p-1">
                            <Combobox.Input
                                aria-label={searchLabel}
                                placeholder={searchLabel}
                                maxLength={255}
                                render={<Input />}
                            />
                        </div>
                        <Combobox.Status className="px-2 text-sm text-muted-foreground">
                            {result?.error ? (
                                <span className="block py-1 text-destructive">{result.error}</span>
                            ) : !result ? (
                                <span className="block py-1">Loading…</span>
                            ) : matches.length === 0 ? (
                                <div className="py-1">
                                    {(!search.trim() && result.page?.last_page === 1 && emptyMessage) ||
                                        'No matching options'}
                                </div>
                            ) : (result.page?.last_page ?? 0) > 1 ? (
                                <span className="block py-1">Search to narrow the results.</span>
                            ) : null}
                        </Combobox.Status>
                        <Combobox.List className="max-h-56 overflow-y-auto">
                            {(option: NamedOption) => (
                                <Combobox.Item
                                    key={option.id}
                                    value={option}
                                    className="flex min-h-7 cursor-default items-center justify-between gap-2 rounded-xl px-2 py-1 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                                >
                                    <span className="min-w-0 wrap-anywhere">{option.name}</span>
                                    <Combobox.ItemIndicator>
                                        <Check aria-hidden="true" className="size-4 shrink-0" />
                                    </Combobox.ItemIndicator>
                                </Combobox.Item>
                            )}
                        </Combobox.List>
                    </Combobox.Popup>
                </Combobox.Positioner>
            </Combobox.Portal>
        </Combobox.Root>
    );
}
