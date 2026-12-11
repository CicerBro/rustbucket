export interface User {
    id: number;
    name: string;
    email: string;
    is_admin: boolean;
}

export interface AuthProps {
    [key: string]: unknown;
    auth: { user: User | null };
    name: string;
    brand: { logo_url: string | null; favicon_url: string | null };
    registration_open: boolean;
    guest_uploads_enabled: boolean;
}
