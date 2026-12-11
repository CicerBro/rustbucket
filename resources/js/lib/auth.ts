export interface User {
    id: number;
    name: string;
    email: string;
    is_admin: boolean;
}

export interface AuthProps {
    [key: string]: unknown;
    auth: { user: User | null };
}
