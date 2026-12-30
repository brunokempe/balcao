/**
 * Paleta padrão do Balcão. Nenhum componente usa estes valores direto: eles passam pelo tema,
 * e cada loja pode trocar as cores com `createTheme`.
 */
export const brand = {
  teal: '#0F6E66',
  deepTeal: '#0A4D48',
  amber: '#E8A33D',
  ochre: '#7A4E00',
  ink: '#1F2A2E',
} as const;

export interface Theme {
  color: {
    canvas: string;
    surface: string;
    surfaceSunken: string;
    line: string;
    lineStrong: string;
    text: string;
    textMuted: string;
    primary: string;
    primaryHover: string;
    onPrimary: string;
    primarySoft: string;
    onPrimarySoft: string;
    /** Decorativo e textos grandes. Para texto pequeno, use `accentText`. */
    accent: string;
    accentText: string;
    accentSoft: string;
    success: string;
    successSoft: string;
    warning: string;
    warningSoft: string;
    danger: string;
    dangerSoft: string;
    focus: string;
  };
  font: { family: string };
  text: {
    xs: string;
    sm: string;
    md: string;
    lg: string;
    xl: string;
    '2xl': string;
    display: string;
  };
  space: {
    1: string;
    2: string;
    3: string;
    4: string;
    5: string;
    6: string;
    8: string;
    10: string;
  };
  /** `feature` é o canto das áreas de destaque. */
  radius: { sm: string; md: string; pill: string; feature: string };
  control: { height: string; paddingX: string };
  shadow: { raised: string; overlay: string };
  motion: { fast: string; ease: string };
}
