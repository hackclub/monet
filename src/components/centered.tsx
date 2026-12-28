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
      <div className="slide-up grid w-full max-w-md gap-8 py-12">
        <div className="grid justify-items-center gap-3 text-center">
          <Mark className="mb-1 size-8 text-kumo-brand" />
          <h1 className="font-serif text-4xl tracking-tight text-balance">{title}</h1>
          <p className="text-pretty text-kumo-subtle">{description}</p>
        </div>
        {children && (
          <div className="grid gap-6 rounded-2xl border border-kumo-line bg-kumo-base p-6 [&>button]:w-full [&>button]:justify-center">
            {children}
          </div>
        )}
      </div>
    </main>
  );
}
