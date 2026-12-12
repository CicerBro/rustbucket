import { GlobeIcon, LockIcon } from 'lucide-react';

import { Badge } from '@/components/ui/badge';

export function VisibilityBadge({ isPublic }: { isPublic: boolean }) {
    const Icon = isPublic ? GlobeIcon : LockIcon;

    return (
        <Badge variant={isPublic ? 'default' : 'outline'}>
            <Icon data-icon="inline-start" />
            {isPublic ? 'Public' : 'Private'}
        </Badge>
    );
}
