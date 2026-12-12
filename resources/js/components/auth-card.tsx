import type { ReactNode } from 'react';

import { Brand } from '@/components/brand';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

export function AuthCard({
    title,
    description,
    footer,
    children,
}: {
    title: string;
    description?: string;
    footer?: ReactNode;
    children: ReactNode;
}) {
    return (
        <main className="vault-grid grid min-h-dvh place-items-center px-5 py-12">
            <div className="flex w-full max-w-md flex-col items-center gap-6">
                <Brand />
                <Card className="w-full">
                    <CardHeader className="gap-2 border-b">
                        <CardTitle role="heading" aria-level={1} className="text-2xl tracking-tight sm:text-3xl">
                            {title}
                        </CardTitle>
                        {description && <CardDescription>{description}</CardDescription>}
                    </CardHeader>
                    <CardContent>{children}</CardContent>
                    {footer && <CardFooter className="justify-center border-t">{footer}</CardFooter>}
                </Card>
            </div>
        </main>
    );
}
