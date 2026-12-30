import { describe, expect, it } from 'vitest';
import { barcodeModules, barsOf } from './barcode-svg.ts';

describe('desenho do código de barras', () => {
  it('monta o EAN-13 com as guardas e 95 módulos', () => {
    const modules = barcodeModules('5901234123457') ?? '';
    expect(modules).toHaveLength(95);
    expect(modules.slice(0, 3)).toBe('101');
    expect(modules.slice(45, 50)).toBe('01010');
    expect(modules.slice(-3)).toBe('101');
    // Primeiro dígito 5 → paridade LGGLLG; o "9" fica em L.
    expect(modules.slice(3, 10)).toBe('0001011');
    // Último dígito 7 em R.
    expect(modules.slice(85, 92)).toBe('1000100');
  });

  it('trata UPC-A como EAN-13 com zero à frente e desenha EAN-8', () => {
    expect(barcodeModules('036000291452')).toBe(barcodeModules('0036000291452'));
    expect(barcodeModules('96385074')).toHaveLength(67);
    expect(barcodeModules('LEG-P')).toBeNull();
  });

  it('agrupa barras vizinhas', () => {
    expect(barsOf('0110100111')).toEqual([
      { x: 1, width: 2 },
      { x: 4, width: 1 },
      { x: 7, width: 3 },
    ]);
  });
});
