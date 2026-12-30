import { loadEnv } from '../infrastructure/config/env.ts';
import { makeContainer } from './container.ts';

/** Loja de demonstração para testar o caixa. Recusa rodar em produção. */
const env = loadEnv();
if (env.NODE_ENV === 'production') throw new Error('A demonstração não roda em produção.');

const email = process.env.DEMO_EMAIL ?? 'caixa@balcao.test';
const password = process.env.DEMO_PASSWORD;
if (!password) throw new Error('Defina DEMO_PASSWORD no .env (mínimo de 10 caracteres).');

const container = makeContainer(env, console);
const { access, catalog } = container.services;
try {
  await access.signUp({
    storeName: 'Loja Demonstração',
    ownerName: 'Dona da Loja',
    email,
    password,
  });
  const operator = await access.authenticate(await access.signIn(email, password));
  const pieces = [
    {
      name: 'Legging Fitness',
      priceCents: 12990,
      sizes: ['P', 'M', 'G'],
      colors: ['Preto', 'Vinho'],
    },
    { name: 'Top Esportivo', priceCents: 7990, sizes: ['P', 'M', 'G'], colors: ['Preto'] },
    { name: 'Maiô Natação', priceCents: 15990, sizes: ['P', 'M', 'G', 'GG'], colors: ['Azul'] },
    { name: 'Collant Ballet', priceCents: 9990, sizes: ['4', '6', '8', '10'], colors: ['Rosa'] },
  ];
  for (const [index, piece] of pieces.entries()) {
    await catalog.create(operator.storeId, {
      name: piece.name,
      priceCents: piece.priceCents,
      active: true,
      variants: piece.colors.flatMap((color, colorIndex) =>
        piece.sizes.map((size, sizeIndex) => ({
          sku: `D${index + 1}-${color.slice(0, 3).toUpperCase()}-${size}`,
          barcode: '',
          size,
          color,
          stock: (sizeIndex + colorIndex) % 4 === 0 ? 1 : 6,
        })),
      ),
    });
  }
  console.log(`Loja criada. Entre com ${email} e a senha do .env.`);
} finally {
  container.close();
}
