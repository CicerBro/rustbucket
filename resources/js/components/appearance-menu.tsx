import { ChevronDown, Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const storageKey = 'rustbucket.appearance';

const appearances = {
    auto: { label: 'Auto', icon: Monitor },
    dark: { label: 'Dark', icon: Moon },
    light: { label: 'Light', icon: Sun },
} as const;

type Appearance = keyof typeof appearances;

function parseAppearance(value: string | null | undefined): Appearance {
    return value === 'dark' || value === 'light' ? value : 'auto';
}

function schemeMeta() {
    return document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
}

export function AppearanceMenu() {
    const [appearance, setAppearance] = useState<Appearance>('auto');
    const { label, icon: Icon } = appearances[appearance];

    useEffect(() => {
        setAppearance(parseAppearance(schemeMeta()?.content));

        function synchronize(event: StorageEvent) {
            if (event.key === storageKey || event.key === null) {
                applyAppearance(parseAppearance(event.newValue));
            }
        }

        window.addEventListener('storage', synchronize);
        return () => window.removeEventListener('storage', synchronize);
    }, []);

    function applyAppearance(value: Appearance) {
        const meta = schemeMeta();
        if (meta) meta.content = value === 'auto' ? 'light dark' : value;
        setAppearance(value);
    }

    function changeAppearance(value: string) {
        const next = parseAppearance(value);
        applyAppearance(next);

        try {
            if (next === 'auto') localStorage.removeItem(storageKey);
            else localStorage.setItem(storageKey, next);
        } catch {
            // The current page can still honor the selection when storage is disabled.
        }
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={<Button variant="ghost" className="min-h-9 min-w-9" />}
                aria-label={`Appearance: ${label}`}
            >
                <Icon data-icon="inline-start" />
                <span className="hidden sm:inline">{label}</span>
                <ChevronDown className="hidden text-muted-foreground sm:block" data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-36">
                <DropdownMenuRadioGroup value={appearance} onValueChange={changeAppearance} aria-label="Appearance">
                    {Object.entries(appearances).map(([value, { label, icon: OptionIcon }]) => (
                        <DropdownMenuRadioItem key={value} value={value} closeOnClick>
                            <OptionIcon aria-hidden="true" />
                            {label}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
