export const DEFAULT_PRIMARY = '#1F2E51';
export const DEFAULT_ACCENT = '#E44525';
export const CREAM = '#F7F3EB'; // --background 42 38% 95%
const HEX = /^#[0-9a-fA-F]{6}$/;

export const isHex = (v: string) => HEX.test(v);
export const normalizeHex = (v: string) => {
  const t = v.trim().replace(/^#?/, '#');
  return isHex(t) ? t.toUpperCase() : null;
};

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function luminance(hex: string) {
  const c = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Near-black or near-white (theme inks), whichever reads better on bg. */
export const INK_DARK = '#000000';
export const INK_LIGHT = '#FFFFFF';
export function readableOn(bg: string) {
  return contrast(bg, INK_DARK) >= contrast(bg, INK_LIGHT) ? INK_DARK : INK_LIGHT;
}

export function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}
const triplet = ([h, s, l]: [number, number, number]) => `${h} ${s}% ${Math.max(0, Math.min(100, l))}%`;
const hslVar = (hex: string) => triplet(hexToHsl(hex));
const shift = (hex: string, dl: number) => { const [h, s, l] = hexToHsl(hex); return triplet([h, s, l + dl]); };
function textInk(hex: string) {
  // Keep chosen fills while using readable ink for flat text on cream.
  return contrast(hex, CREAM) >= 4.5 ? hslVar(hex) : '222 38% 15%';
}

export interface ColorCheck { onCream: number; foreground: string; fgRatio: number; safeAsText: boolean }
export function checkColor(hex: string): ColorCheck {
  const fg = readableOn(hex);
  const onCream = contrast(hex, CREAM);
  return { onCream, foreground: fg, fgRatio: contrast(hex, fg), safeAsText: onCream >= 4.5 };
}

export const THEME_VARS = [
  '--primary', '--primary-foreground', '--ring', '--chart-1',
  '--primary-ink', '--accent-ink',
  '--accent', '--accent-foreground', '--chart-2',
  '--sidebar', '--sidebar-foreground', '--sidebar-border', '--sidebar-accent', '--sidebar-accent-foreground',
] as const;

/** Pure: returns CSS var map (HSL triplets) for a palette, or null for defaults/invalid. */
export function themeVars(appearance?: { primaryColor?: string; accentColor?: string } | null): Record<string, string> | null {
  const p = appearance?.primaryColor && normalizeHex(appearance.primaryColor);
  const a = appearance?.accentColor && normalizeHex(appearance.accentColor);
  if (!p || !a) return null;
  if (p === DEFAULT_PRIMARY && a === DEFAULT_ACCENT) return null;
  const pDark = luminance(p) < 0.18;
  const sidebar = hslVar(p);
  return {
    '--primary': hslVar(p),
    '--primary-ink': textInk(p),
    '--accent-ink': textInk(a),
    '--primary-foreground': hslVar(readableOn(p)),
    '--ring': textInk(p),
    '--chart-1': hslVar(p),
    '--accent': hslVar(a),
    '--accent-foreground': hslVar(readableOn(a)),
    '--chart-2': hslVar(a),
    '--sidebar': sidebar,
    '--sidebar-foreground': hslVar(readableOn(p)),
    '--sidebar-border': shift(p, pDark ? 8 : -10),
    '--sidebar-accent': hslVar(p),
    '--sidebar-accent-foreground': hslVar(readableOn(p)),
  };
}

export function applyTheme(vars: Record<string, string> | null, root: HTMLElement = document.documentElement) {
  for (const k of THEME_VARS) root.style.removeProperty(k);
  if (vars) for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}
