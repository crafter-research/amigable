import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

const geist = Geist({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://amigable.crafter.ing"),
  title: "amigable · Consulta Amigable, por fin amigable",
  description:
    "Busca cualquiera de las 3,177 entidades del Estado peruano y mira cuánto gastó, cuánto le falta y dónde se traba. Web, CLI y MCP con centavos exactos del MEF / SIAF.",
  openGraph: {
    title: "amigable · Consulta Amigable, por fin amigable",
    description:
      "El presupuesto público del Perú al centavo exacto (2016-2026). Web, CLI y 7 tools MCP con integridad fail-closed.",
    url: "https://amigable.crafter.ing",
    siteName: "amigable · Crafter Research",
    locale: "es_PE",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "amigable · Consulta Amigable, por fin amigable",
    description:
      "El presupuesto público del Perú al centavo exacto (MEF / SIAF). Web, CLI y MCP.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${geist.variable} ${geistMono.variable}`}
    >
      <body className="min-h-screen antialiased font-sans bg-paper text-ink selection:bg-accent-tint">
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
