import { barcodeModules, barsOf } from './barcode-svg.ts';

/** Margem em branco exigida dos dois lados para o leitor achar o começo e o fim. */
const QUIET_ZONE = 9;
const HEIGHT = 50;

export function Barcode({ code, className }: { code: string; className?: string }) {
  const modules = barcodeModules(code);
  if (!modules) return null;
  const width = modules.length + QUIET_ZONE * 2;
  return (
    <svg
      viewBox={`0 0 ${width} ${HEIGHT}`}
      className={className}
      role="img"
      aria-label={`Código de barras ${code}`}
      shapeRendering="crispEdges"
    >
      <rect width={width} height={HEIGHT} fill="#fff" />
      {barsOf(modules).map(({ x, width: barWidth }) => (
        <rect key={x} x={x + QUIET_ZONE} width={barWidth} height={HEIGHT} fill="#000" />
      ))}
    </svg>
  );
}

export const canPrintBarcode = (code: string) => barcodeModules(code) !== null;
