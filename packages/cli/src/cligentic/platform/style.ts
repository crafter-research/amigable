// cligentic block: style (adopted from Railly/cligentic registry/platform/style.ts)
// 256-color semantic terminal styling routed through one shouldColor() gate,
// plus visible-width helpers so styled columns never misalign.

import { shouldColor } from "./detect.ts";

const wrap = (code: string, text: string): string =>
  shouldColor() ? `\x1b[${code}m${text}\x1b[0m` : text;

export const bold = (t: string): string => wrap("1", t);
export const dim = (t: string): string => wrap("2", t);
export const italic = (t: string): string => wrap("3", t);
export const underline = (t: string): string => wrap("4", t);

// Fixed 256-color semantic palette
export const danger = (t: string): string => wrap("38;5;203", t);
export const warn = (t: string): string => wrap("38;5;214", t);
export const ok = (t: string): string => wrap("38;5;114", t);
export const info = (t: string): string => wrap("38;5;110", t);
export const muted = (t: string): string => wrap("38;5;245", t);
export const strong = (t: string): string => wrap("38;5;255", t);
export const faint = (t: string): string => wrap("38;5;238", t);

export function stripAnsi(text: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: measuring without ANSI is the point
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}

export function visibleWidth(text: string): number {
  return stripAnsi(text).length;
}

export function padVisible(text: string, width: number): string {
  const missing = width - visibleWidth(text);
  return missing > 0 ? text + " ".repeat(missing) : text;
}

export function padStartVisible(text: string, width: number): string {
  const missing = width - visibleWidth(text);
  return missing > 0 ? " ".repeat(missing) + text : text;
}

export function truncateVisible(text: string, width: number): string {
  if (visibleWidth(text) <= width) return text;
  const plain = stripAnsi(text);
  return width <= 1 ? plain.slice(0, width) : `${plain.slice(0, width - 1)}…`;
}
