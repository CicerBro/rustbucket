import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';

import { Toaster } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';

void createInertiaApp({
    serverHead: true,
    withApp: (app) => (
        <TooltipProvider>
            <Toaster>{app}</Toaster>
        </TooltipProvider>
    ),
    progress: {
        color: 'var(--sidebar-primary)',
    },
});

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
