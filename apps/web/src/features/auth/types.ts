/** User as returned by `GET /auth/me` (apps/api/internal/auth/models.go). */
export interface AuthUser {
  id: string;
  email: string;
  email_verified: boolean;
  name: string;
  avatar_url: string;
  created_at: string;
  updated_at: string;
}
