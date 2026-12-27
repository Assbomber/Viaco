import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { THEMES } from "@/lib/theme/themes";
import { themeScript } from "@/lib/theme/themeScript";
import { ThemeSync } from "@/lib/theme/themeStore";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Viaco — Travel together, live on the map",
    template: "%s · Viaco",
  },
  description:
    "See who's moving your way. Find verified travelers on your route, split the journey, and travel together.",
  applicationName: "Viaco",
  openGraph: {
    title: "Viaco — Travel together, live on the map",
    description:
      "See who's moving your way. Find verified travelers on your route and split the journey.",
    siteName: "Viaco",
    type: "website",
  },
};

export const viewport: Viewport = {
  // Until the visitor picks a theme, the browser colour follows the device.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEMES.light.browserColor },
    { media: "(prefers-color-scheme: dark)", color: THEMES.dark.browserColor },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme is set before paint by themeScript, so the server's value differs.
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${inter.variable} ${jakarta.variable} ${jetbrainsMono.variable} antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh bg-canvas text-fg">
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
