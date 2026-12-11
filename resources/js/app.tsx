import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';

import { Toaster } from '@/components/ui/toast';

void createInertiaApp({
    serverHead: true,
    withApp: (app) => <Toaster>{app}</Toaster>,
    progress: {
        color: '#61afef',
    },
});

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
