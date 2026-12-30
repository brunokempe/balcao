import { signUpInput } from '@balcao/contracts';
import { Alert, Button, Card, Logo, TextField } from '@balcao/ui-kit';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import styles from '../../app/app.module.css';
import { useForm } from '../../shared/lib/use-form.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { useSignUp } from './session-api.ts';

export function SignUpPage() {
  usePageTitle('Cadastrar loja');
  const navigate = useNavigate();
  const signUp = useSignUp();
  const { values, set, errors, message, validate, showError } = useForm(signUpInput, {
    storeName: '',
    ownerName: '',
    email: '',
    password: '',
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const data = validate();
    if (data) signUp.mutate(data, { onSuccess: () => navigate('/pecas'), onError: showError });
  }

  return (
    <div className={styles.auth}>
      <Card>
        <section>
          <Logo className={styles.authLogo} />
          <h1>Cadastre sua loja</h1>
          <form onSubmit={submit} noValidate className={styles.form}>
            <TextField
              label="Nome da loja"
              value={values.storeName}
              error={errors.storeName}
              onChange={(event) => set({ storeName: event.target.value })}
            />
            <TextField
              label="Seu nome"
              autoComplete="name"
              value={values.ownerName}
              error={errors.ownerName}
              onChange={(event) => set({ ownerName: event.target.value })}
            />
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
              autoComplete="new-password"
              hint="Ao menos 10 caracteres."
              value={values.password}
              error={errors.password}
              onChange={(event) => set({ password: event.target.value })}
            />
            {message && <Alert tone="danger">{message}</Alert>}
            <Button type="submit" fullWidth loading={signUp.isPending}>
              Criar loja
            </Button>
          </form>
          <p>
            Já tem conta? <Link to="/entrar">Entrar</Link>
          </p>
        </section>
      </Card>
    </div>
  );
}
