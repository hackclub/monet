"use client";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useId, useState } from "react";

/** A list with thin lines between rows, and one highlight that slides to whichever row the pointer is on. */
export function GlideList<T>({
  items,
  itemKey,
  bleed = false,
  children,
}: {
  items: readonly T[];
  itemKey: (item: T) => string;
  /** Lets the highlight reach past the column, so the text lines up with what is above it. */
  bleed?: boolean;
  children: (item: T) => React.ReactNode;
}) {
  const id = useId();
  const [hovered, setHovered] = useState<string | null>(null);
  return (
    <LayoutGroup id={id}>
      <ul className={bleed ? "-mx-4" : undefined} onPointerLeave={() => setHovered(null)}>
        {items.map((item) => {
          const key = itemKey(item);
          return (
            <li
              key={key}
              className="group/row relative isolate flex min-h-16 items-center gap-4 px-4 py-3 before:absolute before:inset-x-4 before:top-0 before:h-px before:bg-kumo-line first:before:hidden"
              onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(key)}
            >
              <AnimatePresence>
                {hovered === key && (
                  <motion.span
                    aria-hidden
                    layoutId="highlight"
                    className="absolute inset-0 -z-10 rounded-lg bg-kumo-tint"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ type: "spring", stiffness: 520, damping: 42 }}
                  />
                )}
              </AnimatePresence>
              {children(item)}
            </li>
          );
        })}
      </ul>
    </LayoutGroup>
  );
}
