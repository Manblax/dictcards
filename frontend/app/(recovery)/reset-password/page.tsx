"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AuthPasswordInput from "@/components/AuthPasswordInput";
import { PasswordResetError, resetPassword } from "@/lib/api";
import { clearAuthSession } from "@/lib/auth";
import { BackToLogin, primaryAction, RecoveryHeading } from "../Recovery";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function readLink() {
      // Reopening an email in the same tab can change only the fragment.
      if (!window.location.hash) {
        setToken((current) => current ?? "");
        return;
      }
      const value = new URLSearchParams(window.location.hash.slice(1)).get("token");
      window.history.replaceState(null, "", window.location.pathname);
      setToken(value && /^[\w-]{43}$/.test(value) ? value : "");
      setComplete(false);
      setError("");
    }
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !token) return;
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") ?? "");
    if (!password.trim() || Array.from(password).length < 8) {
      setError("Пароль должен содержать не менее 8 символов.");
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError("Пароль слишком длинный. Используйте не более 72 байт.");
      return;
    }
    if (password !== formData.get("confirmation")) {
      setError("Пароли не совпадают. Проверьте оба поля.");
      return;
    }

    setError("");
    setPending(true);
    try {
      await resetPassword(token, password);
      setComplete(true);
      setToken("");
      clearAuthSession();
      router.refresh();
    } catch (error) {
      const status = error instanceof PasswordResetError ? error.status : 0;
      if (status === 410) setToken("");
      else if (status === 429) setError("Слишком много запросов. Попробуйте через минуту.");
      else setError("Не удалось изменить пароль. Попробуйте ещё раз.");
    } finally {
      setPending(false);
    }
  }

  if (token === null) {
    return <span role="status" aria-label="Загрузка" className="loading loading-spinner text-primary" />;
  }

  if (complete) {
    return (
      <>
        <RecoveryHeading icon="done" title="Пароль изменён">
          Все прежние сеансы завершены. Войдите с новым паролем, чтобы продолжить занятия.
        </RecoveryHeading>
        <Link href="/login" className={primaryAction}>
          Войти
        </Link>
      </>
    );
  }

  if (!token) {
    return (
      <>
        <RecoveryHeading icon="expired" title="Ссылка недействительна">
          Откройте ссылку из последнего письма. Если прошло больше 30 минут, запросите новую.
        </RecoveryHeading>
        <Link href="/forgot-password" className={primaryAction}>
          Запросить новую ссылку
        </Link>
        <BackToLogin />
      </>
    );
  }

  return (
    <>
      <RecoveryHeading icon="lock" title="Новый пароль">
        Используйте не менее 8 символов. После смены пароля войдите заново на всех устройствах.
      </RecoveryHeading>
      <form key={token} method="post" className="space-y-5" onSubmit={submit} onChange={() => setError("")}>
        <AuthPasswordInput
          id="new-password"
          label="Новый пароль"
          placeholder="Введите новый пароль"
          autoComplete="new-password"
          name="password"
          required
          disabled={pending}
        />
        <AuthPasswordInput
          id="confirm-password"
          label="Повторите пароль"
          placeholder="Введите пароль ещё раз"
          autoComplete="new-password"
          name="confirmation"
          required
          disabled={pending}
        />
        {error && (
          <p className="text-sm font-medium text-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={primaryAction} disabled={pending}>
          {pending ? "Сохраняем…" : "Сохранить пароль"}
        </button>
      </form>
      <BackToLogin />
    </>
  );
}
