import { createTheme } from './create-theme.ts';
import { brand, type Theme } from './tokens.ts';

export const lightTheme: Theme = {
  color: {
    canvas: '#F3F6F5',
    surface: '#FFFFFF',
    surfaceSunken: '#E8EEEC',
    line: '#D6E0DD',
    lineStrong: '#7C8C88',
    text: brand.ink,
    textMuted: '#55625F',
    primary: brand.teal,
    primaryHover: brand.deepTeal,
    onPrimary: '#FFFFFF',
    primarySoft: '#DDF0EC',
    onPrimarySoft: brand.deepTeal,
    accent: brand.amber,
    accentText: brand.ochre,
    accentSoft: '#FDF0DA',
    success: '#1C6B4A',
    successSoft: '#E2F3EB',
    warning: '#7A4B00',
    warningSoft: '#FDF1D8',
    danger: '#A3213C',
    dangerSoft: '#FCE8EC',
    focus: brand.teal,
  },
  font: { family: "'Metropolis', 'Segoe UI', sans-serif" },
  text: {
    xs: '0.75rem',
    sm: '0.875rem',
    md: '1rem',
    lg: '1.1875rem',
    xl: '1.5rem',
    '2xl': '2rem',
    display: 'clamp(2.5rem, 7.2vw, 5.75rem)',
  },
  space: {
    1: '0.25rem',
    2: '0.5rem',
    3: '0.75rem',
    4: '1rem',
    5: '1.5rem',
    6: '2rem',
    8: '3rem',
    10: '4.5rem',
  },
  radius: { sm: '4px', md: '8px', pill: '999px', feature: '16px' },
  control: { height: '2.875rem', paddingX: '1.125rem' },
  shadow: {
    raised: '0 1px 2px rgb(31 42 46 / 0.08)',
    overlay: '0 18px 48px rgb(31 42 46 / 0.22)',
  },
  motion: { fast: '160ms', ease: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
};

/** Áreas escuras, como a barra do caixa. */
export const nightTheme = createTheme(
  {
    color: {
      canvas: brand.ink,
      surface: '#2B393D',
      surfaceSunken: '#172023',
      line: '#3E4F54',
      lineStrong: '#8FA3A0',
      text: '#FFFFFF',
      textMuted: '#C9D5D2',
      primary: '#FFFFFF',
      primaryHover: '#DDF0EC',
      onPrimary: brand.deepTeal,
      primarySoft: '#33474B',
      onPrimarySoft: '#FFFFFF',
      accentText: '#FFD08A',
      focus: '#FFFFFF',
    },
  },
  lightTheme,
);

/** Telas de gestão: mesma marca, controles mais compactos. */
export const adminTheme = createTheme(
  { control: { height: '2.5rem', paddingX: '0.875rem' } },
  lightTheme,
);
