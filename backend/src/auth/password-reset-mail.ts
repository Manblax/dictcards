import { Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';

export const RESET_MINUTES = 30;

export function createPasswordResetMailer() {
  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASSWORD,
    SMTP_FROM,
    FRONTEND_URL,
  } = process.env;
  const port = Number(SMTP_PORT || 587);
  const production = process.env.NODE_ENV === 'production';
  if (
    !SMTP_HOST ||
    !SMTP_FROM ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    Boolean(SMTP_USER) !== Boolean(SMTP_PASSWORD)
  ) {
    return null;
  }

  const origin = FRONTEND_URL || 'http://localhost:3000';
  if (!URL.canParse(origin)) return null;
  const { protocol } = new URL(origin);
  if (protocol !== 'https:' && (production || protocol !== 'http:')) {
    return null;
  }

  const transport = createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465 && (production || Boolean(SMTP_USER)),
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  // SMTP responses can contain private information. Never log the exception or message.
  const send = async (email: string, subject: string, text: string) => {
    try {
      await transport.sendMail({
        from: SMTP_FROM,
        to: { name: '', address: email },
        subject,
        text,
      });
    } catch {
      Logger.error('Password reset email delivery failed', 'PasswordReset');
    }
  };

  return {
    link(email: string, token: string) {
      const url = new URL('/reset-password', origin);
      url.hash = new URLSearchParams({ token }).toString();
      return send(
        email,
        'Восстановление пароля в dictcards',
        [
          'Чтобы задать новый пароль в dictcards, перейдите по ссылке.',
          url.href,
          '',
          `Ссылка действует ${RESET_MINUTES} минут. Использовать её можно один раз.`,
          'Если вы не запрашивали смену пароля, просто проигнорируйте это письмо.',
        ].join('\n'),
      );
    },
    changed(email: string) {
      return send(
        email,
        'Пароль в dictcards изменён',
        'Пароль вашего аккаунта в dictcards изменён. Все прежние сеансы завершены. Если это сделали не вы, восстановите доступ через страницу входа.',
      );
    },
  };
}
