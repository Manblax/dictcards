import { cookies } from "next/headers";
import { tokenExpiresAt } from "./auth-token";

export async function getServerAuthToken() {
  const cookieStore = await cookies();

  const token = cookieStore.get("token")?.value;
  return token && tokenExpiresAt(token) > Date.now() ? token : null;
}
