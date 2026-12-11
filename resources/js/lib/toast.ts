import { toast } from '@/components/ui/toast';

export function notifyCopied() {
    toast.add({ title: 'Copied to clipboard', type: 'success' });
}
