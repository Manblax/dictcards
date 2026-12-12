interface AuthInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  labelAction?: React.ReactNode;
}

export default function AuthInput({ label, labelAction, className = "", ...props }: AuthInputProps) {
  return (
    <div className="form-control w-full">
      <div className="flex items-center justify-between gap-2 pb-1.5">
        <label className="text-neutral-content font-medium text-sm" htmlFor={props.id}>
          {label}
        </label>
        {labelAction}
      </div>
      <input
        className={`auth-input input min-h-11 w-full rounded-xl border-[var(--app-border)] bg-[var(--app-field)] text-[var(--app-text-strong)] placeholder:text-[var(--app-field-placeholder)] transition-colors focus:border-[var(--app-focus)] focus:bg-[var(--app-field-focus)] aria-invalid:border-error/70 aria-invalid:bg-error/10 ${className}`}
        {...props}
      />
    </div>
  );
}
