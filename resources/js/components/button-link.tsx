import { Link } from '@inertiajs/react';
import type { VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type ButtonVariants = VariantProps<typeof buttonVariants>;
type ButtonLinkProps = Omit<ComponentProps<typeof Link>, keyof ButtonVariants> & ButtonVariants;

export function ButtonLink({ className, variant, size, ...props }: ButtonLinkProps) {
    return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
