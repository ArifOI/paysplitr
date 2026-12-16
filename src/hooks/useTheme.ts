import { useEffect, useState } from 'react';
import { ThemePreference } from '../types';

export function useTheme(initialPreference?: ThemePreference) {
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    if (initialPreference) return initialPreference;
    const saved = localStorage.getItem('splitledger_theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    return 'system';
  });

  const [resolvedDark, setResolvedDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const shouldBeDark = theme === 'dark' || (theme === 'system' && mq.matches);
      setResolvedDark(shouldBeDark);
      if (shouldBeDark) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      document.documentElement.style.colorScheme = shouldBeDark ? 'dark' : 'light';
      let themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (!themeMeta) {
        themeMeta = document.createElement('meta');
        themeMeta.name = 'theme-color';
        document.head.appendChild(themeMeta);
      }
      themeMeta.setAttribute('content', shouldBeDark ? '#020617' : '#ffffff');
    };

    applyTheme();
    localStorage.setItem('splitledger_theme', theme);

    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [theme]);

  return { theme, setTheme: setThemeState, resolvedDark };
}
