export type LogoVariant = 'symbol' | 'wordmark' | 'full';
export type LogoTone = 'brand' | 'mono';

export interface LogoProps {
  variant?: LogoVariant;
  /** `mono` pinta tudo com a cor do texto ao redor; use sobre fundos escuros. */
  tone?: LogoTone;
  /** Passe `null` quando a marca for só decorativa. */
  title?: string | null;
  className?: string;
}

/** Barras de um código de barras estilizado: posição e largura em unidades do símbolo. */
const BARS = [
  [9, 3],
  [14, 1.5],
  [17.5, 4],
  [23.5, 1.5],
  [27, 3],
] as const;

const VIEW_BOXES: Record<LogoVariant, string> = {
  symbol: '0 0 40 40',
  wordmark: '48 0 112 40',
  full: '0 0 160 40',
};

/** Marca provisória do Balcão: um balcão visto de frente com um código de barras. */
export function Logo({ variant = 'full', tone = 'brand', title = 'Balcão', className }: LogoProps) {
  const accessibility = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true };
  const primary = tone === 'brand' ? 'var(--bc-color-primary)' : 'currentColor';
  const accent = tone === 'brand' ? 'var(--bc-color-accent)' : 'currentColor';
  return (
    <svg viewBox={VIEW_BOXES[variant]} className={className} {...accessibility}>
      {variant !== 'wordmark' && (
        <g>
          <rect x="2" y="4" width="36" height="32" rx="8" fill={primary} />
          {BARS.map(([x, width]) => (
            <rect key={x} x={x} y="11" width={width} height="14" fill="#fff" />
          ))}
          <rect x="7" y="29" width="26" height="3" rx="1.5" fill={accent} />
        </g>
      )}
      {variant !== 'symbol' && (
        <text
          x="50"
          y="28"
          fill={tone === 'brand' ? 'var(--bc-color-text)' : 'currentColor'}
          fontFamily="var(--bc-font-family)"
          fontSize="24"
          fontWeight="700"
        >
          balcão
        </text>
      )}
    </svg>
  );
}
