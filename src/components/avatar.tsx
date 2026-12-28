const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  return [words[0], words.length > 1 ? words.at(-1) : ""]
    .map((word) => [...(word ?? "")][0])
    .join("");
};

/** Stands in for a photo. The name is always written next to it, so screen readers skip it. */
export const Avatar = ({ name, className }: { name: string; className: string }) => (
  <span
    aria-hidden
    className={`grid shrink-0 place-items-center rounded-full font-medium uppercase ${className}`}
  >
    {initials(name)}
  </span>
);
