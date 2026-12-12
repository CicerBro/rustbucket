import { requestJson } from '@/lib/api';

export type Folder = {
    id: number;
    name: string;
    share_token: string | null;
    created_at: string;
    updated_at: string;
};

export const foldersEndpoint = '/library/folders';

export function addFileToFolder(folderId: number, fileId: number) {
    return requestJson(`${foldersEndpoint}/${folderId}/files/${fileId}`, { method: 'PUT' });
}
