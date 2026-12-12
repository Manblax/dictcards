import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Восстановление пароля | dictcards",
  referrer: "no-referrer",
  robots: { index: false },
};

export default function RecoveryLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-page flex min-h-[calc(100dvh-var(--app-header-height))] items-center justify-center px-4 py-8 sm:py-10">
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}
