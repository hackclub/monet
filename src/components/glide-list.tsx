"use client";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useId, useState } from "react";

/** A list with thin lines between rows, and one highlight that slides to whichever row the pointer is on. */
export function GlideList<T>({
  items,
  itemKey,
  children,
}: {
  items: readonly T[];
  itemKey: (item: T) => string;
  children: (item: T) => React.ReactNode;
}) {
  const id = useId();
  const [hovered, setHovered] = useState<string | null>(null);
  return (
    <LayoutGroup id={id}>
      <ul onPointerLeave={() => setHovered(null)}>
        {items.map((item) => {
          const key = itemKey(item);
          return (
            <li
              key={key}
              className="group/row relative isolate flex min-h-16 items-center gap-3 px-3 py-3 before:absolute before:inset-x-3 sm:gap-4 sm:px-4 sm:before:inset-x-4 before:top-0 before:h-px before:bg-kumo-line first:before:hidden"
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
