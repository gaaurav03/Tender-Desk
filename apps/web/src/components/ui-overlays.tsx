'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import { cx } from './ui-base';

// ---------- Dialog ----------

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx(
        'm-auto w-[calc(100%-24px)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-[var(--shadow-pop)] open:animate-[var(--animate-slide-up)]',
        { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-3xl' }[size],
      )}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5">
            <div>
              <h2 className="text-[16px] font-semibold tracking-[-0.01em]">{title}</h2>
              {description && <p className="mt-1 text-[13px] text-muted">{description}</p>}
            </div>
            <button
              onClick={onClose}
              className="-mr-1 -mt-1 rounded-md p-1.5 text-muted hover:bg-sunken hover:text-ink"
              aria-label="Close"
            >
              <Icon name="x" />
            </button>
          </div>
          {children && <div className="scrollbar-thin overflow-y-auto px-5 pb-4">{children}</div>}
          {footer && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-canvas/60 px-5 py-3">{footer}</div>
          )}
        </div>
      )}
    </dialog>
  );
}

// ---------- Toasts ----------

interface Toast {
  id: number;
  tone: 'ok' | 'bad' | 'neutral';
  title: string;
  body?: string;
}

const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => undefined);

export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.tone === 'bad' ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-3 lg:bottom-5 lg:items-end lg:pr-5"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex w-full max-w-sm animate-[var(--animate-slide-up)] items-start gap-3 rounded-xl border border-white/10 bg-navy px-4 py-3 text-white shadow-[var(--shadow-pop)]"
          >
            <Icon
              name={t.tone === 'bad' ? 'alert' : t.tone === 'ok' ? 'check' : 'info'}
              size={16}
              className={cx(
                'mt-0.5 shrink-0',
                t.tone === 'bad' ? 'text-[#ff9b8f]' : t.tone === 'ok' ? 'text-[#7fd6a6]' : 'text-[#b9c4f5]',
              )}
            />
            <div className="min-w-0 text-[13px]">
              <p className="font-medium">{t.title}</p>
              {t.body && <p className="mt-0.5 text-white/70">{t.body}</p>}
            </div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Wraps an async action: busy flag, success toast, error toast. Returns the action result or undefined on error. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(key: string, fn: () => Promise<T>, success?: string | ((r: T) => string)): Promise<T | undefined> => {
      setBusy(key);
      try {
        const r = await fn();
        if (success) toast({ tone: 'ok', title: typeof success === 'function' ? success(r) : success });
        return r;
      } catch (e) {
        toast({ tone: 'bad', title: e instanceof Error ? e.message : 'Something went wrong' });
        throw e;
      } finally {
        setBusy(null);
      }
    },
    [toast],
  );
  return { busy, run };
}
