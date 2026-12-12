import { useId } from 'react';

import { ButtonLink } from '@/components/button-link';
import { foldersEndpoint } from '@/components/library/folders';
import { SearchableSelect } from '@/components/library/searchable-select';
import type { NamedOption } from '@/components/library/selector-options';
import { Field, FieldLabel } from '@/components/ui/field';

export function FolderSelect({
    value,
    onChange,
    currentFolderId,
    disabled,
}: {
    value: NamedOption | null;
    onChange: (value: NamedOption | null) => void;
    currentFolderId?: number;
    disabled?: boolean;
}) {
    const id = useId();

    return (
        <Field>
            <FieldLabel htmlFor={id}>Folder</FieldLabel>
            <SearchableSelect
                id={id}
                endpoint={foldersEndpoint}
                label="Folder"
                searchLabel="Search folders"
                placeholder="Choose a folder"
                value={value}
                onChange={onChange}
                excludeId={currentFolderId}
                disabled={disabled}
                emptyMessage={
                    <div className="grid gap-2">
                        <p>
                            {currentFolderId
                                ? 'Create another folder to add this file there.'
                                : 'Create a folder to organize this file.'}
                        </p>
                        <ButtonLink href="/dashboard/files" variant="outline" className="justify-self-start">
                            Open Files
                        </ButtonLink>
                    </div>
                }
            />
        </Field>
    );
}
