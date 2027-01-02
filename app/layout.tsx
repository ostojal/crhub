import { ThemeProvider } from "@/components/theme-provider";
import { ProgressBar } from "@/components/progress-bar";
import { Toaster } from "@/components/ui/sonner";
import { APP_NAME } from "@/lib/constants";
import { isIosApp } from "@/lib/ios/app";
import { cn } from "@/lib/utils";
import type { Metadata, Viewport } from "next";
import { SessionProvider } from "next-auth/react";
import { Roboto, Roboto_Slab } from "next/font/google";
import { headers } from "next/headers";
import { Suspense } from "react";
import Navbar from "../components/navbar";
import "./globals.css";

const robotoSlabHeading = Roboto_Slab({
  subsets: ["latin"],
  variable: "--font-heading",
});

const roboto = Roboto({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  // Mora da se poklapa sa imenom aplikacije na Google OAuth consent screen-u
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description:
    "Interni CRM alat za vođenje poslovnih kontakata, raspodelu posla u timu i komunikaciju sa kontaktima.",

  // Podrazumevano van pretrage; javna početna i politika privatnosti to
  // pojedinačno nadjačavaju
  robots: {
    index: false,
  },

  icons: {
    // Oznaka verzije: Safari dugo pamti staru ikonicu sa iste adrese
    icon: "/favicon.ico?v=2",
    apple: "/apple-touch-icon.png?v=2",
    shortcut: "/favicon-16x16.png?v=2",
  },

  manifest: "/site.webmanifest",

  // Dodato na početni ekran iPhone-a: ime ispod ikonice i statusna traka
  appleWebApp: { title: APP_NAME, statusBarStyle: "default" },
};

export async function generateViewport(): Promise<Viewport> {
  return {
    // Bez ovoga iOS ne javlja koliko mesta zauzima crtica na dnu ekrana
    // (safe-area-inset), pa bi prekrila donju traku. U aplikaciji za iPhone
    // trake crta sistem i sam odmiče sadržaj od njih.
    viewportFit: (await isIosApp()) ? "auto" : "cover",
    // Iste boje kao --background u globals.css
    themeColor: [
      { media: "(prefers-color-scheme: light)", color: "#ffffff" },
      { media: "(prefers-color-scheme: dark)", color: "#09090b" },
    ],
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Skripta za temu je inline, pa joj treba nonce iz CSP-a (proxy.ts)
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      lang="sr-Latn"
      data-ios-app={(await isIosApp()) || undefined}
      className={cn(
        "h-full",
        "antialiased",
        "font-sans",
        roboto.variable,
        robotoSlabHeading.variable,
      )}
      suppressHydrationWarning
    >
      <body className="flex min-h-svh flex-col">
        <SessionProvider>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
            nonce={nonce}
          >
            {/* Tastaturom se odmah stiže do sadržaja, bez prolaska kroz meni */}
            <a
              href="#sadrzaj"
              className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
            >
              Preskoči na sadržaj
            </a>
            <Suspense fallback={null}>
              <ProgressBar />
            </Suspense>
            <Navbar />
            <div
              id="sadrzaj"
              tabIndex={-1}
              className="flex flex-1 flex-col outline-none"
            >
              {children}
            </div>
            <Toaster richColors />
          </ThemeProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
