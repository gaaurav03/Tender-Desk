// No imports from the 'use client' UI files: the 404 page draws this on the server.

/** The Tender Desk mark: a list with a magnifier. The same drawing is the favicon (app/icon.svg). */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-lg bg-ink text-white"
      style={{ width: size, height: size }}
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

export function Logo({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <div className={`flex items-center gap-2.5 ${className ?? ''}`}>
      <BrandMark size={size} />
      <span className="text-[15px] font-semibold tracking-[-0.01em]">Tender Desk</span>
    </div>
  );
}
