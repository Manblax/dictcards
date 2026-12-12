import { redirect } from "next/navigation";
import { getModule, getModules, SessionRejectedError } from "./api";
import { getServerAuthToken } from "./server-auth";

function redirectIfRejected(error: unknown, destination: string) {
  if (error instanceof SessionRejectedError) {
    redirect(`/login?error=session_expired&redirect=${encodeURIComponent(destination)}`);
  }
}

export async function getModuleForPage(id: string, destination: string) {
  const token = await getServerAuthToken();
  if (!token) redirect(`/login?redirect=${encodeURIComponent(destination)}`);

  try {
    return await getModule(id, { token });
  } catch (error) {
    redirectIfRejected(error, destination);
    throw error;
  }
}

export async function getModulesForPage(token: string, destination: string, take: number, query?: string) {
  try {
    return await getModules(0, take, { token, query });
  } catch (error) {
    redirectIfRejected(error, destination);
    console.error("Failed to load modules", error);
    return null;
  }
}
