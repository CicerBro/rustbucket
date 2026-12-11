import { UploadBox } from '@/components/upload-box';

const guestLimit = 16 * 1024 * 1024;

export function GuestUploadBox({ maxFileBytes = guestLimit }: { maxFileBytes?: number }) {
    return <UploadBox maxFileBytes={Math.min(maxFileBytes, guestLimit)} showFilesLink={false} guest />;
}

export default GuestUploadBox;
