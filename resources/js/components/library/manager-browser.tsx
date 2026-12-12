import { EllipsisIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

export function ManagerBrowser({
    label,
    toolbar,
    footer,
    children,
}: {
    label: string;
    toolbar?: ReactNode;
    footer?: ReactNode;
    children: ReactNode;
}) {
    return (
        <Card role="region" aria-label={label} className="@container min-w-0 gap-0 py-0">
            {toolbar && (
                <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:px-4">
                    {toolbar}
                </CardHeader>
            )}
            <CardContent className="min-w-0 px-0">{children}</CardContent>
            {footer && (
                <CardFooter className="flex-wrap justify-between gap-3 border-t p-3 text-xs text-muted-foreground sm:px-4">
                    {footer}
                </CardFooter>
            )}
        </Card>
    );
}

export function ManagerItemMenu({ label, children }: { label: string; children: ReactNode }) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} title={label} />}>
                <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-max max-w-60 min-w-40">
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
