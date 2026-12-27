import { Mark } from "~/components/mark";

/** One thing to do, on a page of its own. */
export function Centered({
  title,
  description,
  children,
}: {
  title: string;
  description: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <main className="grid min-h-svh place-items-center px-4">
      <div className="enter grid w-full max-w-sm justify-items-start gap-6">
        <Mark className="size-8 text-kumo-link" />
        <div className="grid gap-1.5">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-kumo-subtle">{description}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
