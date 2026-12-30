/**
 * Chave de acesso da NF-e/NFC-e (44 dígitos), conforme o Manual de Orientação do Contribuinte:
 * cUF(2) AAMM(2+2) CNPJ(14) mod(2) série(3) nNF(9) tpEmis(1) cNF(8) cDV(1).
 */
export interface AccessKeyParts {
  /** Código IBGE da UF: 35 = São Paulo. */
  uf: string;
  year: number;
  month: number;
  cnpj: string;
  model: 55 | 65;
  series: number;
  number: number;
  /** 1 = normal; 9 = contingência off-line da NFC-e. */
  emissionType: 1 | 9;
  /** Código numérico aleatório de 8 dígitos, que impede adivinhar a chave. */
  code: string;
}

const pad = (value: number | string, size: number) => String(value).padStart(size, '0');

/** Módulo 11 com pesos de 2 a 9 da direita para a esquerda; resto 0 ou 1 vira dígito 0. */
export function mod11(digits: string): number {
  const sum = [...digits]
    .reverse()
    .reduce((total, digit, index) => total + Number(digit) * ((index % 8) + 2), 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function buildAccessKey(parts: AccessKeyParts): string {
  const body = [
    pad(parts.uf, 2),
    pad(parts.year % 100, 2),
    pad(parts.month, 2),
    pad(parts.cnpj, 14),
    pad(parts.model, 2),
    pad(parts.series, 3),
    pad(parts.number, 9),
    String(parts.emissionType),
    pad(parts.code, 8),
  ].join('');
  if (!/^\d{43}$/.test(body)) throw new Error('Dados da chave de acesso inválidos.');
  return body + mod11(body);
}

/**
 * cNF aleatório de 8 dígitos. A Sefaz recusa cNF igual ao número da nota, então sorteia de novo
 * nesse caso. `random` devolve um inteiro em [0, 10^8).
 */
export function accessCode(number: number, random: () => number): string {
  for (;;) {
    const code = pad(random(), 8);
    if (code !== pad(number, 8)) return code;
  }
}

/** Chave em blocos de 4, como deve aparecer no DANFE. */
export const formatAccessKey = (key: string) => key.replace(/(\d{4})(?=\d)/g, '$1 ');
