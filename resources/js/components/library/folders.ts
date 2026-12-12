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

export function addFilesToFolder(folderId: number, ids: number[]) {
    return requestJson<{ added_ids: number[]; remaining_ids: number[] }>(`${foldersEndpoint}/${folderId}/files`, {
        method: 'PUT',
        body: { ids },
    });
}
