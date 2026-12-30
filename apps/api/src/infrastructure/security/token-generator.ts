import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { TokenGenerator } from '../../application/ports/gateways.ts';

export const tokenGenerator: TokenGenerator = {
  id: () => randomUUID(),
  token: () => randomBytes(32).toString('base64url'),
  hash: (token) => createHash('sha256').update(token).digest('hex'),
};
