import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/source-serif-4/opsz.css";
import "~/styles/globals.css";

import type { Metadata } from "next";

import { Providers } from "~/components/providers";
import { copy } from "~/lib/copy";
import { themeScript } from "~/lib/theme";

export const metadata: Metadata = {
  title: copy.app.name,
  description: copy.app.description,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="bg-kumo-canvas text-base text-kumo-default antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
