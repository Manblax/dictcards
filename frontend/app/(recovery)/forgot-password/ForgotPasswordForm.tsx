"use client";

import { useEffect, useState } from "react";
import AuthInput from "@/components/AuthInput";
import { PasswordResetError, requestPasswordReset } from "@/lib/api";
import { BackToLogin, primaryAction, RecoveryHeading } from "../Recovery";

export default function ForgotPasswordForm({ loginHref }: { loginHref: string }) {
  const [email, setEmail] = useState("");
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!sentAt) return;
    const timer = setInterval(() => {
      const remaining = Math.max(0, 60 - Math.floor((Date.now() - sentAt) / 1000));
      setSeconds(remaining);
      if (!remaining) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [sentAt]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || seconds > 0) return;
    const address = sentAt ? email : String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setError("");
    setPending(true);
    try {
      await requestPasswordReset(address);
      setEmail(address);
      setSentAt(Date.now());
      setSeconds(60);
    } catch (error) {
      const status = error instanceof PasswordResetError ? error.status : 0;
      if (status === 400) setError("Проверьте адрес электронной почты.");
      else if (status === 429) setError("Слишком много запросов. Попробуйте через минуту.");
      else setError("Не удалось отправить письмо. Попробуйте позже.");
    } finally {
      setPending(false);
    }
  }

  let action = sentAt ? "Отправить ещё раз" : "Отправить ссылку";
  if (seconds > 0) action = `Повторить через ${seconds} с`;
  if (pending) action = "Отправляем…";

  return (
    <>
      {sentAt ? (
        <RecoveryHeading icon="mail" title="Проверьте почту">
          Если у вас есть аккаунт, мы отправим ссылку для смены пароля на адрес{" "}
          <strong className="text-sm text-[var(--app-text-strong)]">{email}</strong>.
        </RecoveryHeading>
      ) : (
        <RecoveryHeading icon="key" title="Восстановление пароля">
          Укажите почту, привязанную к аккаунту. Мы пришлём ссылку для смены пароля.
        </RecoveryHeading>
      )}

      <form method="post" className="space-y-5" onSubmit={submit}>
        {sentAt ? (
          <p className="text-sm text-[var(--app-text-muted)]">
            Ссылка действует 30 минут. Если письма нет во входящих, проверьте папку «Спам».
          </p>
        ) : (
          <AuthInput
            id="recovery-email"
            label="Эл. почта"
            placeholder="user@email.com"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            maxLength={254}
            name="email"
            defaultValue={email}
            onChange={() => setError("")}
            required
            disabled={pending}
          />
        )}
        {error && (
          <p className="text-sm font-medium text-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={primaryAction} disabled={pending || seconds > 0}>
          {action}
        </button>
      </form>
      {sentAt && (
        <button
          type="button"
          className="btn btn-ghost mt-3 min-h-11 w-full rounded-xl"
          disabled={pending}
          onClick={() => {
            setSentAt(null);
            setSeconds(0);
            setError("");
          }}
        >
          Изменить адрес
        </button>
      )}
      <BackToLogin href={loginHref} />
    </>
  );
}
