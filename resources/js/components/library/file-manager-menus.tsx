import { Copy, Download, FolderPlus, Globe, Lock, Pencil, Tags, Trash2, X } from 'lucide-react';

import { foldersEndpoint, type Folder } from '@/components/library/folders';
import { filesEndpoint, type FileItem } from '@/components/library/items';
import { ManagerItemMenu } from '@/components/library/manager-browser';
import { Button, buttonVariants } from '@/components/ui/button';
import { DropdownMenuGroup, DropdownMenuItem } from '@/components/ui/dropdown-menu';

export function FolderActions({
    folder,
    zipEnabled,
    pending,
    onRename,
    onDelete,
    onShare,
}: {
    folder: Folder;
    zipEnabled: boolean;
    pending: boolean;
    onRename: () => void;
    onDelete: () => void;
    onShare: (makePublic: boolean) => void;
}) {
    return (
        <div className="flex items-center justify-end gap-0.5">
            {zipEnabled && (
                <DownloadAction
                    href={`${foldersEndpoint}/${folder.id}/archive`}
                    label={`Download ${folder.name} as ZIP`}
                />
            )}
            <ManagerItemMenu label={`Actions for ${folder.name}`}>
                <DropdownMenuGroup>
                    <DropdownMenuItem onClick={onRename}>
                        <Pencil /> Rename folder
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={pending} onClick={() => onShare(true)}>
                        {folder.share_token ? (
                            <>
                                <Copy /> Copy public link
                            </>
                        ) : (
                            <>
                                <Globe /> Make public and copy link
                            </>
                        )}
                    </DropdownMenuItem>
                    {folder.share_token && (
                        <DropdownMenuItem disabled={pending} onClick={() => onShare(false)}>
                            <Lock /> Make private
                        </DropdownMenuItem>
                    )}
                </DropdownMenuGroup>
            </ManagerItemMenu>
            <Button
                variant="ghost-destructive"
                size="icon-sm"
                aria-label={`Delete ${folder.name}`}
                title="Delete folder"
                onClick={onDelete}
            >
                <Trash2 />
            </Button>
        </div>
    );
}

export function FileActions({
    file,
    pending,
    onRename,
    onAddToFolder,
    onRemoveFromFolder,
    onEditTags,
    onChangeVisibility,
    onCopy,
    onDelete,
}: {
    file: FileItem;
    pending: boolean;
    onRename: () => void;
    onAddToFolder: () => void;
    onRemoveFromFolder?: () => void;
    onEditTags: () => void;
    onChangeVisibility: () => void;
    onCopy: (url: string) => void;
    onDelete: () => void;
}) {
    return (
        <div className="flex items-center justify-end gap-0.5">
            <DownloadAction href={`${filesEndpoint}/${file.id}/download`} label={`Download ${file.name}`} />
            <ManagerItemMenu label={`Actions for ${file.name}`}>
                <DropdownMenuGroup>
                    <DropdownMenuItem onClick={onRename}>
                        <Pencil /> Rename file
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onAddToFolder}>
                        <FolderPlus /> Add to folder
                    </DropdownMenuItem>
                    {onRemoveFromFolder && (
                        <DropdownMenuItem disabled={pending} onClick={onRemoveFromFolder}>
                            <X /> Remove from folder
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={onEditTags}>
                        <Tags /> Manage tags
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={pending} onClick={onChangeVisibility}>
                        {file.is_public ? (
                            <>
                                <Lock /> Make private
                            </>
                        ) : (
                            <>
                                <Globe /> Make public
                            </>
                        )}
                    </DropdownMenuItem>
                    {file.url && (
                        <DropdownMenuItem onClick={() => file.url && onCopy(file.url)}>
                            <Copy /> Copy public link
                        </DropdownMenuItem>
                    )}
                </DropdownMenuGroup>
            </ManagerItemMenu>
            <Button
                variant="ghost-destructive"
                size="icon-sm"
                aria-label={`Delete ${file.name}`}
                title="Delete file"
                onClick={onDelete}
            >
                <Trash2 />
            </Button>
        </div>
    );
}

function DownloadAction({ href, label }: { href: string; label: string }) {
    return (
        <a
            className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
            aria-label={label}
            title={label}
            href={href}
            download
        >
            <Download />
        </a>
    );
}
