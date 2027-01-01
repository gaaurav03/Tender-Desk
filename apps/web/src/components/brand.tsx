// No imports from the 'use client' UI files: the 404 page draws this on the server.

/** The Tender Desk mark: a list with a magnifier. The same drawing is the favicon (app/icon.svg). */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-lg text-white shadow-[0_1px_0_rgb(255_255_255/0.2)_inset,0_4px_12px_-4px_rgb(46_71_201/0.6)]"
      style={{ width: size, height: size, background: 'var(--gradient-brand)' }}
    >
      <svg
        width={Math.round(size * 0.55)}
        height={Math.round(size * 0.55)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 7h16M4 12h10M4 17h6" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    </span>
  );
}

/**
 * The logo, linking to the landing page. A plain link, not next/link: the error pages draw it too, some of them
 * outside the app's router.
 */
export function Logo({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <a href="/" className={`flex w-fit items-center gap-2.5 rounded-lg ${className ?? ''}`}>
      <BrandMark size={size} />
      <span className="text-[15px] font-semibold tracking-[-0.01em]">Tender Desk</span>
    </a>
  );
}
