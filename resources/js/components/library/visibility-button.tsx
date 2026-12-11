import { GlobeIcon, LockIcon } from 'lucide-react';
import { useState } from 'react';
import { errorMessage, itemName, type PreviewFile, type SnippetItem } from '@/components/library/items';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { requestJson } from '@/lib/api';

type Visibility = Pick<PreviewFile, 'is_public' | 'url'>;

export function VisibilityButton({
    item,
    onChanged,
}: {
    item: PreviewFile | SnippetItem;
    onChanged: (visibility: Visibility) => void | Promise<void>;
}) {
    const [pending, setPending] = useState(false);
    const name = itemName(item);
    const action = item.is_public ? 'Make private' : 'Make public';
    const Icon = item.is_public ? GlobeIcon : LockIcon;

    async function changeVisibility() {
        setPending(true);
        try {
            const collection = 'name' in item ? 'files' : 'snippets';
            const { is_public, url } = await requestJson<Visibility>(`/library/${collection}/${item.id}`, {
                method: 'PATCH',
                body: { is_public: !item.is_public },
            });
            await onChanged({ is_public, url });
            toast.add({ title: is_public ? 'Now public' : 'Now private', description: name, type: 'success' });
        } catch (error) {
            toast.add({ title: 'Could not change visibility', description: errorMessage(error), type: 'error' });
        } finally {
            setPending(false);
        }
    }

    return (
        <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="cursor-pointer"
            aria-label={item.is_public ? `Make ${name} private` : `Make ${name} public`}
            title={action}
            disabled={pending}
            onClick={() => void changeVisibility()}
        >
            {pending ? <Spinner aria-hidden="true" /> : <Icon aria-hidden="true" />}
        </Button>
    );
}
