import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import { Toaster } from "sonner";
import { FAMILY_COOKIE, MODE_COOKIE, parseFamily, parseMode, themeClasses } from "@/lib/theme";
import "./globals.css";

// Self-hosted (src/app/fonts) rather than next/font/google: the Google
// variant downloads the files at build time, and a failed download broke the
// Vercel build. Variable fonts, so one file covers every weight we use.
const sora = localFont({
  src: "./fonts/sora-latin-wght.woff2",
  variable: "--font-sora",
  weight: "100 800",
  display: "swap",
});

const dmSans = localFont({
  src: "./fonts/dm-sans-latin-wght.woff2",
  variable: "--font-dm-sans",
  weight: "100 1000",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin-wght.woff2",
  variable: "--font-jetbrains-mono",
  weight: "100 800",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Finance Lab",
  description: "Personal finance tracker",
  appleWebApp: {
    capable: true,
    title: "Finance Lab",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#1a2030",
  // Android Chrome: the on-screen keyboard shrinks the page instead of
  // covering it, so bottom sheets stay above it (iOS: see FormDialog).
  interactiveWidget: "resizes-content",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  // Mode and family are read here, on the server, so the first frame already
  // has the right classes (no flash). THEME_FAMILY only sets the family until
  // the user picks one in Settings › Appearance (lib/theme.ts, ADR-077).
  const mode = parseMode(cookieStore.get(MODE_COOKIE)?.value);
  const family = parseFamily(cookieStore.get(FAMILY_COOKIE)?.value, process.env.THEME_FAMILY);

  return (
    <html
      lang="en"
      className={`${themeClasses(mode, family).join(" ")} ${sora.variable} ${dmSans.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="h-full">
        {children}
        <Toaster richColors position="bottom-right" />
      </body>
    </html>
  );
}
