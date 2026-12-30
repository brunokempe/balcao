import { DomainError } from './errors.ts';

/** Tamanhos de GTIN (EAN-8, UPC-A, EAN-13 e GTIN-14): todos terminam com dígito verificador. */
const GTIN_LENGTHS = new Set([8, 12, 13, 14]);
/** Código interno: letras, números, hífen e ponto, como os leitores enviam um Code 128. */
const INTERNAL_CODE = /^[A-Z0-9.-]{1,32}$/;
/**
 * EAN-13 começando com "2" é reservado para uso dentro da própria loja: nunca colide com
 * código de fornecedor. O "0" seguinte separa dos códigos de balança (peso e preço).
 */
const IN_STORE_PREFIX = '20';
const IN_STORE_DIGITS = 10;

/** Dígito verificador GS1 (módulo 10, pesos 3 e 1 a partir da direita). */
export function gtinCheckDigit(body: string): number {
  const sum = [...body]
    .reverse()
    .reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10;
}

export const isGtin = (code: string) =>
  /^\d+$/.test(code) &&
  GTIN_LENGTHS.has(code.length) &&
  gtinCheckDigit(code.slice(0, -1)) === Number(code.at(-1));

/** O leitor pode mandar espaços ou letras minúsculas; o código guardado é sempre o mesmo. */
export const normalizeBarcode = (raw: string) => raw.replace(/\s+/g, '').toUpperCase();

export function assertValidBarcode(code: string): void {
  const isNumericGtinLength = /^\d+$/.test(code) && GTIN_LENGTHS.has(code.length);
  if (isNumericGtinLength && !isGtin(code)) {
    throw new DomainError(
      'invalid',
      'invalid_barcode',
      `O código ${code} tem o dígito verificador errado. Confira se foi digitado ou lido certo.`,
    );
  }
  if (!INTERNAL_CODE.test(code)) {
    throw new DomainError(
      'invalid',
      'invalid_barcode',
      'Use até 32 letras, números, hífen ou ponto no código de barras.',
    );
  }
}

/** EAN-13 de uso interno, para peças que não vieram com código do fornecedor. */
export function inStoreBarcode(sequence: number): string {
  const body = IN_STORE_PREFIX + String(sequence).padStart(IN_STORE_DIGITS, '0');
  if (body.length !== IN_STORE_PREFIX.length + IN_STORE_DIGITS) {
    throw new Error('A sequência de códigos internos acabou.');
  }
  return body + gtinCheckDigit(body);
}
