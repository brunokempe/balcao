import { signInInput } from '@balcao/contracts';
import { Alert, Button, Card, Logo, TextField } from '@balcao/ui-kit';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import styles from '../../app/app.module.css';
import { useForm } from '../../shared/lib/use-form.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { useSignIn } from './session-api.ts';

export function SignInPage() {
  usePageTitle('Entrar');
  const navigate = useNavigate();
  const signIn = useSignIn();
  const { values, set, errors, message, validate, showError } = useForm(signInInput, {
    email: '',
    password: '',
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const data = validate();
    if (data) signIn.mutate(data, { onSuccess: () => navigate('/'), onError: showError });
  }

  return (
    <div className={styles.auth}>
      <Card>
        <section>
          <Logo className={styles.authLogo} />
          <h1>Entrar no caixa</h1>
          <form onSubmit={submit} noValidate className={styles.form}>
            <TextField
              label="E-mail"
              type="email"
              autoComplete="username"
              value={values.email}
              error={errors.email}
              onChange={(event) => set({ email: event.target.value })}
            />
            <TextField
              label="Senha"
              type="password"
              autoComplete="current-password"
              value={values.password}
              error={errors.password}
              onChange={(event) => set({ password: event.target.value })}
            />
            {message && <Alert tone="danger">{message}</Alert>}
            <Button type="submit" fullWidth loading={signIn.isPending}>
              Entrar
            </Button>
          </form>
          <p>
            Ainda não usa o Balcão? <Link to="/criar-conta">Cadastre sua loja</Link>
          </p>
        </section>
      </Card>
    </div>
  );
}
