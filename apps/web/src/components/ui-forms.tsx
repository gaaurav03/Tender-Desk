'use client';

import {
  cloneElement,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Icon } from './icons';
import { cx } from './ui-base';

// ---------- Form controls ----------

const control =
  'w-full rounded-lg border border-line-strong bg-surface px-3 text-[14px] text-ink placeholder:text-faint transition-colors hover:border-[#c8c6bd] focus:border-brand focus:outline-none focus:ring-3 focus:ring-brand/15 disabled:bg-sunken disabled:text-muted aria-[invalid=true]:border-bad aria-[invalid=true]:ring-bad/10';

export function Field({
  label,
  hint,
  error,
  children,
  required,
  htmlFor,
  className,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
}) {
  const auto = useId();
  const child = isValidElement<Record<string, unknown>>(children) ? children : null;
  // U-07: a label always names its control. One of our inputs without an id gets one, so pages need not number
  // every field by hand.
  const ownInput =
    !!child &&
    (child.type === Input ||
      child.type === Textarea ||
      child.type === Select ||
      ['input', 'select', 'textarea'].includes(child.type as string));
  const childId = typeof child?.props.id === 'string' ? child.props.id : undefined;
  const id = htmlFor ?? childId ?? (ownInput ? auto : undefined);
  // U-04: the message under a field is read out with it, and an error marks the control invalid.
  const msgId = id && (error || hint) ? `${id}-msg` : undefined;
  const extra: Record<string, unknown> = {};
  if (ownInput && !childId && id) extra.id = id;
  if (child && (ownInput || htmlFor)) {
    if (msgId) extra['aria-describedby'] = msgId;
    if (error) extra['aria-invalid'] = true;
  }
  const field = child && Object.keys(extra).length ? cloneElement(child, extra) : children;
  return (
    <div className={cx('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-[13px] font-medium text-ink-2">
        {label}
        {required && (
          <span className="ml-0.5 text-bad" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {field}
      {error ? (
        <p id={msgId} className="flex items-start gap-1 text-[12.5px] text-bad">
          <Icon name="alert" size={13} className="mt-[2px] shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="text-[12.5px] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function Input({ className, invalid, ...rest }, ref) {
    return <input ref={ref} aria-invalid={invalid || undefined} className={cx(control, 'h-9', className)} {...rest} />;
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }
>(function Textarea({ className, invalid, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cx(control, 'min-h-[84px] py-2', className)}
      {...rest}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(
  function Select({ className, invalid, children, ...rest }, ref) {
    return (
      <div className="relative">
        <select
          ref={ref}
          aria-invalid={invalid || undefined}
          className={cx(control, 'h-9 appearance-none pr-8', className)}
          {...rest}
        >
          {children}
        </select>
        <Icon
          name="chevronDown"
          size={14}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
        />
      </div>
    );
  },
);

export function Checkbox({
  checked,
  onChange,
  label,
  disabled,
  id,
  className,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  const auto = useId();
  const cid = id ?? auto;
  return (
    <label
      htmlFor={cid}
      className={cx(
        'inline-flex cursor-pointer items-center gap-2 text-[13px] text-ink-2',
        disabled && 'cursor-not-allowed opacity-50',
        className,
      )}
    >
      <input
        id={cid}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 cursor-pointer rounded border-line-strong accent-[var(--color-ink)]"
      />
      {label}
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; count?: number }[];
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line bg-sunken p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors',
            value === o.value ? 'bg-surface text-ink shadow-[var(--shadow-card)]' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="num text-[11.5px] text-faint">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- Tabs ----------

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: string; count?: number | null }[];
}) {
  return (
    <div role="tablist" className="scrollbar-thin -mb-px flex gap-1 overflow-x-auto">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx(
            'relative inline-flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-[13.5px] font-medium transition-colors',
            value === t.value ? 'text-ink' : 'text-muted hover:text-ink',
          )}
        >
          {t.label}
          {t.count ? <span className="num rounded-full bg-sunken px-1.5 text-[11px] text-muted">{t.count}</span> : null}
          {value === t.value && <span className="tab-bar absolute inset-x-1.5 bottom-0 h-0.5 rounded-full" />}
        </button>
      ))}
    </div>
  );
}

/**
 * U-04: the errors of a form, listed at the top when a save is refused. It takes the focus so the problem cannot be
 * missed on a long form or a phone, and each line jumps to its field. `attempt` counts save attempts: the summary
 * moves the focus once per attempt, not on every keystroke.
 */
export function FormErrorSummary({
  errors,
  fields,
  attempt,
}: {
  errors: Record<string, string | undefined>;
  /** Field key → its label and the id of its control. Errors for other keys are listed without a link. */
  fields: Record<string, { label: string; id?: string }>;
  attempt: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const list = Object.entries(errors).filter((e): e is [string, string] => !!e[1]);
  const shown = attempt > 0 && list.length > 0;
  useEffect(() => {
    if (shown) ref.current?.focus();
    // Only a new attempt moves the focus.
  }, [attempt]);
  if (!shown) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      aria-labelledby="form-errors-title"
      className="rounded-lg border border-[#f3cbc6] border-l-4 border-l-bad bg-bad-soft px-4 py-3 text-[13px] text-bad shadow-[var(--shadow-card)] outline-none animate-slide-up focus-visible:ring-3 focus-visible:ring-bad/20"
    >
      <p id="form-errors-title" className="flex items-center gap-2 font-semibold">
        <Icon name="alert" size={15} />
        {list.length === 1 ? 'Fix this before saving' : `Fix these ${list.length} things before saving`}
      </p>
      <ul className="mt-1.5 list-disc space-y-0.5 pl-6">
        {list.map(([key, message]) => {
          const f = fields[key];
          const text = f ? `${f.label}: ${message}` : message;
          return (
            <li key={key}>
              {f?.id ? (
                <a
                  href={`#${f.id}`}
                  className="underline underline-offset-2"
                  onClick={(e) => {
                    e.preventDefault();
                    const el = document.getElementById(f.id!);
                    el?.focus();
                    el?.scrollIntoView({ block: 'center' });
                  }}
                >
                  {text}
                </a>
              ) : (
                text
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
