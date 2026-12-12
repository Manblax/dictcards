"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AuthInput from "@/components/AuthInput";
import AuthPasswordInput from "@/components/AuthPasswordInput";
import YandexAuthButton from "@/components/YandexAuthButton";
import { getGoogleAuthUrl, register } from "@/lib/api";
import { getStoredUser, persistAuthSession } from "@/lib/auth";
import { resolveSafeRedirect } from "@/lib/navigation";

function RegisterPageContent({ showGoogleAuth, socialAuthEnabled = true }: { showGoogleAuth: boolean; socialAuthEnabled?: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = resolveSafeRedirect(searchParams.get("redirect"));
  const loginHref =
    redirectTo === "/"
      ? "/login"
      : `/login?redirect=${encodeURIComponent(redirectTo)}`;
  const [isLoading, setIsLoading] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  useEffect(() => {
    if (getStoredUser()) {
      router.replace("/");
    }
  }, [router]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setRegisterError(null);
    setIsLoading(true);

    try {
      const data = await register(Object.fromEntries(formData));
      persistAuthSession(data.access_token, data.user);
      router.replace(redirectTo);
      router.refresh();
    } catch (error: any) {
      const message =
        error?.message === "User with this email or username already exists"
          ? "Пользователь с такой почтой или именем уже существует."
          : error?.message || "Не удалось зарегистрироваться. Попробуйте еще раз.";

      setRegisterError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const hasRegisterError = Boolean(registerError);

  return (
    <RegisterPageLayout
      loginHref={loginHref}
      form={(
        <form method="post" onSubmit={handleSubmit} onChange={() => setRegisterError(null)} className="space-y-4">
          <AuthInput
            id="register-email"
            label="Эл. почта"
            type="email"
            placeholder="user@email.com"
            name="email"
            aria-invalid={hasRegisterError}
            autoComplete="email"
            required
          />

          <AuthInput
            id="register-username"
            label="Имя пользователя"
            type="text"
            placeholder="username"
            name="username"
            aria-invalid={hasRegisterError}
            autoComplete="username"
            required
          />

          <AuthPasswordInput
            id="register-password"
            label="Пароль"
            placeholder="••••••••"
            name="password"
            aria-invalid={hasRegisterError}
            autoComplete="new-password"
            required
          />

          {registerError && (
            <p className="text-sm text-error font-medium -mt-1" role="alert">
              {registerError}
            </p>
          )}

          <button
            type="submit"
            className="btn btn-primary w-full rounded-xl mt-2 font-bold text-primary-content"
            disabled={isLoading}
          >
            {isLoading ? <span className="loading loading-spinner"></span> : "Зарегистрироваться"}
          </button>

          {socialAuthEnabled && !showGoogleAuth && <YandexAuthButton registration />}
          {socialAuthEnabled && showGoogleAuth && <a
            href={getGoogleAuthUrl()}
            className="btn w-full rounded-xl bg-white text-black hover:bg-neutral-100 border border-neutral-300 font-bold"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 mr-2" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.31h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.86c2.26-2.08 3.58-5.15 3.58-8.65Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.86-3c-1.07.72-2.43 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.95H1.28v3.09A12 12 0 0 0 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.28a12 12 0 0 0 0 10.76l3.99-3.09Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.76c1.77 0 3.35.61 4.59 1.8l3.44-3.44C17.94 1.14 15.24 0 12 0A12 12 0 0 0 1.28 6.62l3.99 3.09c.95-2.84 3.6-4.95 6.73-4.95Z"
              />
            </svg>
            Продолжить через Google
          </a>}
        </form>
      )}
    />
  );
}

function RegisterPageLayout({
  form,
  loginHref = "/login",
}: {
  form: React.ReactNode;
  loginHref?: string;
}) {
  return (
    <div className="auth-page flex min-h-[calc(100dvh-var(--app-header-height))] items-center justify-center px-4 py-8 sm:py-10">
      <div className="w-full max-w-md">
        <h1 className="mb-3 text-2xl font-bold text-[var(--app-text-strong)] sm:text-3xl">Регистрация</h1>
        <p className="mb-8 text-neutral-content">
          Создайте аккаунт, чтобы сохранять свои модули и продолжать занятия с любого устройства.
        </p>

        {form}

        <p className="text-center mt-6 text-neutral-content">
          Уже есть аккаунт?{" "}
          <Link href={loginHref} className="text-primary hover:underline">
            Войти
          </Link>
        </p>
      </div>
    </div>
  );
}

function RegisterPageFallback() {
  return <RegisterPageLayout form={<div className="loading loading-spinner text-primary" />} />;
}

export default function RegisterForm({ showGoogleAuth, socialAuthEnabled = true }: { showGoogleAuth: boolean; socialAuthEnabled?: boolean }) {
  return (
    <Suspense fallback={<RegisterPageFallback />}>
      <RegisterPageContent showGoogleAuth={showGoogleAuth} socialAuthEnabled={socialAuthEnabled} />
    </Suspense>
  );
}
