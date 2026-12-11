import { useEffect, useId, useState } from 'react';

import { errorMessage } from '@/components/library/items';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { requestJson } from '@/lib/api';

type Folder = { id: number; name: string };
type FolderPage = { data: Folder[]; last_page: number };
type FolderResult = { folders: Folder[]; error?: string };

export function useFolders(enabled = true) {
    const [result, setResult] = useState<FolderResult>();

    useEffect(() => {
        if (!enabled) return;
        let active = true;

        async function loadFolders() {
            const folders: Folder[] = [];
            for (let page = 1; active; page += 1) {
                const response = await requestJson<FolderPage>(`/library/folders?page=${page}`);
                folders.push(...response.data);
                if (page >= response.last_page) break;
            }
            if (active) setResult({ folders });
        }

        void loadFolders().catch((error: unknown) => {
            if (active) setResult({ folders: [], error: errorMessage(error) });
        });
        return () => {
            active = false;
        };
    }, [enabled]);

    return enabled ? result : undefined;
}

export function FolderSelect({
    label,
    result,
    value,
    onChange,
    allowNoFolder = false,
    disabled = false,
    unavailable = false,
}: {
    label: string;
    result: FolderResult | undefined;
    value: number | null;
    onChange: (value: number | null) => void;
    allowNoFolder?: boolean;
    disabled?: boolean;
    unavailable?: boolean;
}) {
    const id = useId();
    const items = (result?.folders ?? []).map((folder) => ({ value: String(folder.id), label: folder.name }));
    if (allowNoFolder) items.unshift({ value: 'none', label: 'No folder' });
    const selection = value !== null ? String(value) : allowNoFolder ? 'none' : null;
    const error = result?.error ?? (unavailable ? 'That folder is unavailable. Select another destination.' : null);

    return (
        <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Select
                items={items}
                value={selection}
                onValueChange={(selected) => onChange(selected && selected !== 'none' ? Number(selected) : null)}
                disabled={disabled || items.length === 0}
            >
                <SelectTrigger
                    id={id}
                    className="w-full cursor-pointer"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${id}-error` : undefined}
                >
                    <SelectValue placeholder={result ? 'Choose a folder' : 'Loading folders…'}>
                        {value !== null && !result ? 'Loading folders…' : undefined}
                    </SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                    <SelectGroup>
                        {items.map((item) => (
                            <SelectItem key={item.value} value={item.value} className="cursor-pointer">
                                {item.label}
                            </SelectItem>
                        ))}
                    </SelectGroup>
                </SelectContent>
            </Select>
            {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
        </Field>
    );
}
