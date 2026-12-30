import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().default(3434),
    /** Endereço público do caixa; com https, os cookies ficam marcados como seguros. */
    PUBLIC_URL: z.url().default('http://localhost:5174'),
    /**
     * Quantos proxies à frente da API são confiáveis para ler o IP real (ex.: `1` no Fly.io).
     * `true` confia em todos e deixa qualquer um forjar o IP.
     */
    TRUST_PROXY: z
      .string()
      .regex(/^(true|false|\d+)$/, 'use true, false ou o número de proxies')
      .default('false')
      .transform((value) => (/^\d+$/.test(value) ? Number(value) : value === 'true')),
    DATA_DIR: z.string().default('./data'),
    /**
     * Chave de 32 bytes em base64 que cifra certificados, senhas e CSC das lojas. Obrigatória em
     * produção; gere com: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
     */
    FISCAL_SECRET_KEY: z.string().optional(),
    /** `true` troca a Sefaz por um simulador que autoriza tudo. Só fora de produção. */
    SEFAZ_SIMULATOR: z.stringbool().default(false),
    /** Empresa responsável pelo sistema (grupo infRespTec da NFC-e). */
    TECH_CNPJ: z.string().optional(),
    TECH_CONTACT: z.string().optional(),
    TECH_EMAIL: z.string().optional(),
    TECH_PHONE: z.string().optional(),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV === 'production' && env.SEFAZ_SIMULATOR) {
      context.addIssue({
        code: 'custom',
        path: ['SEFAZ_SIMULATOR'],
        message: 'simulador da Sefaz proibido em produção',
      });
    }
    if (env.NODE_ENV === 'production' && !env.FISCAL_SECRET_KEY) {
      context.addIssue({
        code: 'custom',
        path: ['FISCAL_SECRET_KEY'],
        message: 'obrigatória em produção, para guardar os certificados cifrados',
      });
    }
  });

export type Env = z.output<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    (issue) => `  ${issue.path.join('.')}: ${issue.message}`,
  );
  throw new Error(`Configuração inválida:\n${problems.join('\n')}`);
}
