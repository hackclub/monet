/** Monet's own mark: a lily pad with one drop of water beside it. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M11 13 14.6 3.4A10 10 0 1 0 20.7 10.3Z" />
      <circle cx="19.4" cy="4.9" r="2.1" />
    </svg>
  );
}
