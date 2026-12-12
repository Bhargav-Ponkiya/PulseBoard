/** The user attached to a request by the JWT strategy. */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  isDemo: boolean;
}
