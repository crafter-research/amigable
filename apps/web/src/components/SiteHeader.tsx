"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AmigableMark } from "./AmigableMark";

type Scheme = "system" | "light" | "dark";

export function SiteHeader() {
  const [scheme, setScheme] = useState<Scheme>("system");

  useEffect(() => {
    const saved = window.localStorage.getItem(
      "amigable-theme",
    ) as Scheme | null;
    if (saved === "light" || saved === "dark" || saved === "system") {
      setScheme(saved);
      document.documentElement.dataset.colorScheme = saved;
    }
  }, []);

  const cycleTheme = () => {
    const next: Scheme =
      scheme === "system" ? "dark" : scheme === "dark" ? "light" : "system";
    setScheme(next);
    document.documentElement.dataset.colorScheme = next;
    window.localStorage.setItem("amigable-theme", next);
  };

  const label =
    scheme === "system" ? "Auto" : scheme === "dark" ? "Oscuro" : "Claro";

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-rule bg-paper/90 backdrop-blur">
      <div className="mx-auto flex h-full max-w-[1220px] items-center justify-between gap-4 px-5 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-ink hover:opacity-85 transition-opacity shrink-0"
        >
          <AmigableMark className="h-6 w-6 shrink-0" />
          <span className="font-sans text-[20px] font-semibold tracking-[-0.045em] leading-none">
            amigable
          </span>
        </Link>

        <nav
          aria-label="Navegación principal"
          className="flex items-center gap-4 sm:gap-6 text-[14px] font-medium tracking-[-0.005em] text-ink-2 whitespace-nowrap"
        >
          <Link
            href="/cierre-2026"
            className="text-brass-ink hover:text-ink transition-colors"
          >
            Cierre 2026
          </Link>
          <Link
            href="/#explorar"
            className="hidden sm:inline hover:text-ink transition-colors"
          >
            Explorador
          </Link>
          <Link href="/conectar" className="hover:text-ink transition-colors">
            Usar con IA
          </Link>
          <Link
            href="/metodologia"
            className="hidden md:inline hover:text-ink transition-colors"
          >
            Metodología
          </Link>
          <Link
            href="/changelog"
            className="hidden lg:inline hover:text-ink transition-colors"
          >
            Changelog
          </Link>
          <button
            type="button"
            onClick={cycleTheme}
            aria-label={`Tema: ${label}`}
            title={`Tema: ${label} (clic para cambiar)`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-control border border-rule bg-paper-card text-ink-2 hover:border-rule-strong hover:text-ink transition-colors cursor-pointer"
          >
            {scheme === "dark" ? (
              <svg
                width="15"
                height="15"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M13.5 9.8A5.8 5.8 0 0 1 6.2 2.5a5.8 5.8 0 1 0 7.3 7.3Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : scheme === "light" ? (
              <svg
                width="15"
                height="15"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="8"
                  cy="8"
                  r="3"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <path
                  d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg
                width="15"
                height="15"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="8"
                  cy="8"
                  r="5.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <path
                  d="M8 2.5A5.5 5.5 0 0 1 8 13.5V2.5Z"
                  fill="currentColor"
                />
              </svg>
            )}
          </button>
        </nav>
      </div>
    </header>
  );
}
