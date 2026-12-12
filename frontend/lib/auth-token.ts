export const SESSION_REJECTED_EVENT = "session-rejected";

// Only the API verifies the signature and checks for revoked sessions.
export function tokenExpiresAt(token: string | null | undefined): number {
  if (!token) return 0;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[\w-]+$/.test(part))) return 0;

  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload));
    if (!Number.isSafeInteger(exp) || exp <= 0) return 0;
    const expiresAt = new Date(exp * 1000).getTime();
    return Number.isFinite(expiresAt) ? expiresAt : 0;
  } catch {
    return 0;
  }
}
