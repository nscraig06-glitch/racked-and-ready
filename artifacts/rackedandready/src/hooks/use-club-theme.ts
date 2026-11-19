import { useEffect } from 'react';
import { applyTheme, themeVars } from '@/lib/theme';

/** Applies workspace colors to :root; any missing appearance/error/unmount clears overrides. */
export function useClubTheme(primary?: string, accent?: string) {
  useEffect(() => {
    applyTheme(primary && accent ? themeVars({ primaryColor: primary, accentColor: accent }) : null);
    return () => applyTheme(null);
  }, [primary, accent]);
}
