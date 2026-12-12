import { resolveSafeRedirect } from "@/lib/navigation";
import ForgotPasswordForm from "./ForgotPasswordForm";

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const { redirect } = await searchParams;
  const target = resolveSafeRedirect(typeof redirect === "string" ? redirect : null);
  const loginHref = target === "/" ? "/login" : `/login?redirect=${encodeURIComponent(target)}`;
  return <ForgotPasswordForm loginHref={loginHref} />;
}
