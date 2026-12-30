import QRCode from 'qrcode';
import { useMemo } from 'react';

/** QR Code em SVG, desenhado como retângulos: imprime nítido em qualquer térmica. */
export function QrCode({ value, className }: { value: string; className?: string }) {
  const rows = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const size = modules.size;
    return {
      size,
      bars: Array.from({ length: size }, (_, row) => {
        const runs: { x: number; width: number }[] = [];
        for (let column = 0; column < size; column += 1) {
          if (!modules.get(row, column)) continue;
          const last = runs.at(-1);
          if (last && last.x + last.width === column) last.width += 1;
          else runs.push({ x: column, width: 1 });
        }
        return runs;
      }),
    };
  }, [value]);
  const margin = 2;
  const total = rows.size + margin * 2;
  return (
    <svg
      viewBox={`0 0 ${total} ${total}`}
      className={className}
      role="img"
      aria-label="QR Code para consultar a NFC-e"
      shapeRendering="crispEdges"
    >
      <rect width={total} height={total} fill="#fff" />
      {rows.bars.map((runs, row) =>
        runs.map(({ x, width }) => (
          <rect
            key={`${row}-${x}`}
            x={x + margin}
            y={row + margin}
            width={width}
            height={1}
            fill="#000"
          />
        )),
      )}
    </svg>
  );
}
