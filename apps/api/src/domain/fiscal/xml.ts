/**
 * Escritor de XML que já produz a forma canônica (C14N 1.0) exigida na assinatura da NF-e:
 * sem declaração, sem tags vazias abreviadas, atributos na ordem informada (que deve ser a
 * alfabética) e escape padronizado. Assim o texto assinado é exatamente o texto enviado.
 */

export interface XmlElement {
  name: string;
  attributes: [string, string][];
  children: XmlNode[];
}
export type XmlNode = XmlElement | string;

type Child = XmlNode | null | undefined | false;

/** Filhos `null`, `undefined` ou `false` somem: é como se escreve um campo opcional. */
export const el = (
  name: string,
  children: Child | Child[] = [],
  attributes: [string, string][] = [],
) => ({
  name,
  attributes,
  children: (Array.isArray(children) ? children : [children]).filter(
    (child): child is XmlNode => child !== null && child !== undefined && child !== false,
  ),
});

/** Campo opcional: só aparece quando há valor. */
export const opt = (name: string, value: string | null | undefined) =>
  value === null || value === undefined || value === '' ? null : el(name, value);

const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');

const escapeAttribute = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#x9;')
    .replace(/\n/g, '&#xA;')
    .replace(/\r/g, '&#xD;');

export function serialize(node: XmlNode): string {
  if (typeof node === 'string') return escapeText(node);
  const attributes = node.attributes
    .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
    .join('');
  return `<${node.name}${attributes}>${node.children.map(serialize).join('')}</${node.name}>`;
}

/** Texto aceito pela Sefaz: sem quebras de linha nem espaços repetidos ou nas pontas. */
export const fiscalText = (text: string, max: number) =>
  text.replace(/\s+/g, ' ').trim().slice(0, max);
