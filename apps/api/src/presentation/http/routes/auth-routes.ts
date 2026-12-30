import { signInInput, signUpInput, type OperatorDto } from '@balcao/contracts';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { SESSION_HOURS } from '../../../application/access/access-service.ts';
import type { AppServices } from '../../services.ts';

export const SESSION_COOKIE = 'balcao_session';
const COOKIE_PATH = '/api';
const strict = (max: number) => ({
  config: { rateLimit: { max, timeWindow: '10 minutes' } },
});

export interface AuthRoutesOptions {
  services: AppServices;
  secureCookies: boolean;
}

export async function authRoutes(
  app: FastifyInstance,
  { services, secureCookies }: AuthRoutesOptions,
) {
  const { access } = services;

  async function startSession(reply: FastifyReply, token: string): Promise<OperatorDto> {
    reply.setCookie(SESSION_COOKIE, token, {
      path: COOKIE_PATH,
      httpOnly: true,
      sameSite: 'strict',
      secure: secureCookies,
      maxAge: SESSION_HOURS * 3600,
    });
    return access.authenticate(token);
  }

  app.post('/signup', strict(5), async (request, reply) => {
    const token = await access.signUp(signUpInput.parse(request.body));
    reply.status(201);
    return startSession(reply, token);
  });

  app.post('/session', strict(10), async (request, reply) => {
    const { email, password } = signInInput.parse(request.body);
    return startSession(reply, await access.signIn(email, password));
  });

  app.get('/session', (request): Promise<OperatorDto> =>
    access.authenticate(request.cookies[SESSION_COOKIE]),
  );

  app.delete('/session', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) await access.signOut(token);
    reply.clearCookie(SESSION_COOKIE, { path: COOKIE_PATH });
    return reply.status(204).send();
  });
}
