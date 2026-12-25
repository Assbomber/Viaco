import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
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
  themeColor: "#070B14",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${jakarta.variable} ${jetbrainsMono.variable} antialiased`}
    >
      <body className="min-h-dvh bg-obsidian-900 text-slate-50">{children}</body>
    </html>
  );
}
