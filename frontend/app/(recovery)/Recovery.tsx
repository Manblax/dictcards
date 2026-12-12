import Link from "next/link";

const icons = {
  key: <path d="M14 13a5.5 5.5 0 1 0-3-3l-8 8v3h4v-3h3v-3h2l2-2Zm3-6h.01" />,
  mail: (
    <>
      <rect x="2" y="4" width="20" height="16" rx="3" />
      <path d="m3 6 9 7 9-7" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="12" rx="3" />
      <path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2" />
    </>
  ),
  done: <path d="m4 12 5 5L20 6" />,
  expired: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
};

export function RecoveryHeading({
  icon,
  title,
  children,
}: {
  icon: keyof typeof icons;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div aria-live="polite" className="mb-7">
      <svg viewBox="0 0 68 56" className="mb-5 h-14 w-[68px] text-primary" aria-hidden="true">
        <rect
          x="4"
          y="6"
          width="52"
          height="40"
          rx="9"
          fill="currentColor"
          opacity=".3"
          transform="rotate(-12 30 26)"
        />
        <rect x="12" y="13" width="52" height="40" rx="9" fill="currentColor" />
        <g
          transform="translate(26 21)"
          fill="none"
          stroke="var(--color-primary-content)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {icons[icon]}
        </g>
      </svg>
      <h1 className="mb-3 text-[1.375rem] font-bold text-[var(--app-text-strong)] min-[360px]:text-2xl sm:text-3xl">
        {title}
      </h1>
      <p className="text-[var(--app-text-muted)]">{children}</p>
    </div>
  );
}

export const primaryAction = "btn btn-primary min-h-11 w-full rounded-xl font-bold text-primary-content";

export function BackToLogin({ href = "/login" }: { href?: string }) {
  return (
    <div className="mt-4 text-center">
      <Link
        href={href}
        className="inline-flex min-h-11 items-center gap-2 font-medium text-[var(--app-focus)] hover:underline"
      >
        <svg
          className="size-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 12H4m7-7-7 7 7 7" />
        </svg>
        Вернуться ко входу
      </Link>
    </div>
  );
}
