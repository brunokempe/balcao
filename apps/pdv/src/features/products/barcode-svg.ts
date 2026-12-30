/**
 * Desenho de códigos EAN-13, UPC-A e EAN-8 para etiquetas. Cada dígito vira 7 módulos (barras
 * de largura 1); "1" é barra preta. Referência: especificação GS1 General Specifications.
 */

const L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];
const G = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
];
const R = L.map((code) => [...code].map((bit) => (bit === '1' ? '0' : '1')).join(''));
/** No EAN-13 o primeiro dígito não vira barra: ele define a mistura de L e G à esquerda. */
const PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

const START = '101';
const MIDDLE = '01010';
const digitAt = (code: string, index: number) => Number(code[index]);

function ean13Modules(code: string): string {
  const parity = PARITY[digitAt(code, 0)] ?? '';
  const left = [...code.slice(1, 7)]
    .map((digit, index) => (parity[index] === 'G' ? G : L)[Number(digit)])
    .join('');
  const right = [...code.slice(7)].map((digit) => R[Number(digit)]).join('');
  return START + left + MIDDLE + right + START;
}

function ean8Modules(code: string): string {
  const left = [...code.slice(0, 4)].map((digit) => L[Number(digit)]).join('');
  const right = [...code.slice(4)].map((digit) => R[Number(digit)]).join('');
  return START + left + MIDDLE + right + START;
}

/** Sequência de módulos, ou `null` se o código não for desenhável aqui. */
export function barcodeModules(code: string): string | null {
  if (!/^\d+$/.test(code)) return null;
  if (code.length === 13) return ean13Modules(code);
  if (code.length === 12) return ean13Modules(`0${code}`);
  if (code.length === 8) return ean8Modules(code);
  return null;
}

/** Junta módulos pretos vizinhos em retângulos, para o SVG ficar leve. */
export function barsOf(modules: string): { x: number; width: number }[] {
  const bars: { x: number; width: number }[] = [];
  [...modules].forEach((bit, index) => {
    if (bit !== '1') return;
    const last = bars.at(-1);
    if (last && last.x + last.width === index) last.width += 1;
    else bars.push({ x: index, width: 1 });
  });
  return bars;
}
