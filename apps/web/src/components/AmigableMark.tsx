export function AmigableMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="6"
        y="6"
        width="52"
        height="52"
        rx="12"
        fill="none"
        stroke="currentColor"
        strokeWidth="5.5"
      />
      <rect x="17" y="19" width="30" height="6" rx="2" fill="currentColor" />
      <rect
        x="17"
        y="29"
        width="23"
        height="6"
        rx="2"
        fill="currentColor"
        opacity="0.6"
      />
      <rect x="17" y="39" width="16" height="6" rx="2" fill="var(--accent)" />
      <circle cx="44" cy="42" r="3.5" fill="var(--brass)" />
    </svg>
  );
}
