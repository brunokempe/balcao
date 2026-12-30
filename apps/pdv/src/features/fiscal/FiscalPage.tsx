import {
  fiscalSettingsInput,
  type FiscalSettingsDto,
  type FiscalSettingsInput,
} from '@balcao/contracts';
import { Alert, Badge, Button, Card, Checkbox, SelectField, TextField } from '@balcao/ui-kit';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { formatDateTime } from '../../shared/lib/format.ts';
import { useForm } from '../../shared/lib/use-form.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { QueryView } from '../../shared/ui/QueryView.tsx';
import styles from './fiscal.module.css';
import { useFiscalSettings, useSaveFiscalSettings } from './fiscal-api.ts';

type Emitter = FiscalSettingsInput['emitter'];
type Address = Emitter['address'];

const EMPTY: FiscalSettingsInput = {
  enabled: false,
  environment: 2,
  series: 1,
  emitter: {
    cnpj: '',
    stateRegistration: '',
    legalName: '',
    tradeName: '',
    address: {
      street: '',
      number: '',
      complement: '',
      district: '',
      cityCode: '',
      city: '',
      uf: 'SP',
      postalCode: '',
      phone: '',
    },
  },
  cscId: '',
  cscToken: '',
  certificate: null,
};

const toValues = (settings: FiscalSettingsDto | null): FiscalSettingsInput =>
  settings
    ? {
        enabled: settings.enabled,
        environment: settings.environment,
        series: settings.series,
        emitter: settings.emitter,
        cscId: settings.cscId,
        cscToken: '',
        certificate: null,
      }
    : EMPTY;

/** Lê o .pfx no navegador e envia em base64; o arquivo nunca fica salvo no aparelho. */
async function readBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

export function FiscalPage() {
  usePageTitle('Nota fiscal');
  return (
    <QueryView query={useFiscalSettings()}>
      {(settings) => <FiscalForm settings={settings} />}
    </QueryView>
  );
}

function FiscalForm({ settings }: { settings: FiscalSettingsDto | null }) {
  const save = useSaveFiscalSettings();
  const [saved, setSaved] = useState(false);
  const [certificateFile, setCertificateFile] = useState<string | null>(null);
  const [certificatePassword, setCertificatePassword] = useState('');
  const { values, set, errors, message, validate, showError } = useForm(
    fiscalSettingsInput,
    toValues(settings),
  );
  const setEmitter = (changes: Partial<Emitter>) =>
    set((current) => ({ emitter: { ...current.emitter, ...changes } }));
  const setAddress = (changes: Partial<Address>) =>
    set((current) => ({
      emitter: { ...current.emitter, address: { ...current.emitter.address, ...changes } },
    }));

  async function chooseCertificate(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setCertificateFile(file ? await readBase64(file) : null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    const certificate = certificateFile
      ? { base64: certificateFile, password: certificatePassword }
      : null;
    set({ certificate });
    const data = validate();
    if (!data) return;
    save.mutate(
      { ...data, certificate },
      {
        onSuccess: () => {
          setSaved(true);
          setCertificateFile(null);
          setCertificatePassword('');
          set({ cscToken: '', certificate: null });
        },
        onError: showError,
      },
    );
  }

  const address = values.emitter.address;
  return (
    <form className={styles.page} onSubmit={submit} noValidate>
      <header className={styles.header}>
        <h1>Nota fiscal (NFC-e)</h1>
        {settings?.enabled ? (
          <Badge tone="success">
            Emitindo em {settings.environment === 1 ? 'produção' : 'homologação'}
          </Badge>
        ) : (
          <Badge>Desligada</Badge>
        )}
      </header>
      <p className={styles.note}>
        O Balcão emite a NFC-e direto na Sefaz-SP, junto com cada venda. Comece em{' '}
        <strong>homologação</strong> (notas de teste, sem valor fiscal) e só passe para produção
        depois de conferir com o contador.
      </p>

      <Card className={styles.section}>
        <h2>Emissão</h2>
        <Checkbox
          label="Emitir NFC-e nas vendas"
          checked={values.enabled}
          onChange={(event) => set({ enabled: event.target.checked })}
        />
        <div className={styles.grid}>
          <SelectField
            label="Ambiente"
            value={String(values.environment)}
            onChange={(event) => set({ environment: Number(event.target.value) as 1 | 2 })}
          >
            <option value="2">Homologação (teste, sem valor fiscal)</option>
            <option value="1">Produção (vale como cupom fiscal)</option>
          </SelectField>
          <TextField
            label="Série"
            type="number"
            min={1}
            max={889}
            value={values.series}
            error={errors.series}
            onChange={(event) => set({ series: Number(event.target.value) || 1 })}
          />
        </div>
      </Card>

      <Card className={styles.section}>
        <h2>Empresa emitente</h2>
        <div className={styles.grid}>
          <TextField
            label="CNPJ"
            inputMode="numeric"
            value={values.emitter.cnpj}
            error={errors['emitter.cnpj']}
            onChange={(event) => setEmitter({ cnpj: event.target.value })}
          />
          <TextField
            label="Inscrição estadual"
            inputMode="numeric"
            value={values.emitter.stateRegistration}
            error={errors['emitter.stateRegistration']}
            onChange={(event) => setEmitter({ stateRegistration: event.target.value })}
          />
          <TextField
            label="Razão social"
            value={values.emitter.legalName}
            error={errors['emitter.legalName']}
            onChange={(event) => setEmitter({ legalName: event.target.value })}
          />
          <TextField
            label="Nome fantasia"
            value={values.emitter.tradeName}
            onChange={(event) => setEmitter({ tradeName: event.target.value })}
          />
          <TextField
            label="Rua"
            value={address.street}
            error={errors['emitter.address.street']}
            onChange={(event) => setAddress({ street: event.target.value })}
          />
          <TextField
            label="Número"
            value={address.number}
            error={errors['emitter.address.number']}
            onChange={(event) => setAddress({ number: event.target.value })}
          />
          <TextField
            label="Complemento"
            value={address.complement}
            onChange={(event) => setAddress({ complement: event.target.value })}
          />
          <TextField
            label="Bairro"
            value={address.district}
            error={errors['emitter.address.district']}
            onChange={(event) => setAddress({ district: event.target.value })}
          />
          <TextField
            label="Cidade"
            value={address.city}
            error={errors['emitter.address.city']}
            onChange={(event) => setAddress({ city: event.target.value })}
          />
          <TextField
            label="Código IBGE da cidade"
            hint="7 dígitos. São João da Boa Vista: 3549102."
            inputMode="numeric"
            value={address.cityCode}
            error={errors['emitter.address.cityCode']}
            onChange={(event) => setAddress({ cityCode: event.target.value })}
          />
          <TextField
            label="CEP"
            inputMode="numeric"
            value={address.postalCode}
            error={errors['emitter.address.postalCode']}
            onChange={(event) => setAddress({ postalCode: event.target.value })}
          />
          <TextField
            label="Telefone"
            value={address.phone}
            onChange={(event) => setAddress({ phone: event.target.value })}
          />
        </div>
      </Card>

      <Card className={styles.section}>
        <h2>Certificado digital A1 e CSC</h2>
        {settings?.certificate ? (
          <Alert tone="info">
            Certificado guardado
            {settings.certificate.cnpj && ` (CNPJ ${settings.certificate.cnpj})`}, válido até{' '}
            {formatDateTime(settings.certificate.validUntil)}. Envie outro só para trocar.
          </Alert>
        ) : (
          <p className={styles.note}>
            O arquivo .pfx e a senha ficam guardados cifrados no servidor. Ninguém consegue
            baixá-los de volta por esta tela.
          </p>
        )}
        <div className={styles.grid}>
          <label className={styles.file}>
            <span>Arquivo do certificado (.pfx)</span>
            <input
              type="file"
              accept=".pfx,.p12"
              onChange={(event) => void chooseCertificate(event)}
            />
          </label>
          <TextField
            label="Senha do certificado"
            type="password"
            autoComplete="off"
            value={certificatePassword}
            disabled={!certificateFile}
            onChange={(event) => setCertificatePassword(event.target.value)}
          />
          <TextField
            label="Identificador do CSC"
            hint="Número que a Sefaz mostra junto do código, como 000001."
            inputMode="numeric"
            value={values.cscId}
            error={errors.cscId}
            onChange={(event) => set({ cscId: event.target.value })}
          />
          <TextField
            label="Código CSC (token)"
            type="password"
            autoComplete="off"
            placeholder={settings?.hasCscToken ? 'Guardado. Deixe vazio para manter' : ''}
            value={values.cscToken ?? ''}
            onChange={(event) => set({ cscToken: event.target.value })}
          />
        </div>
      </Card>

      {message && <Alert tone="danger">{message}</Alert>}
      {saved && <Alert tone="success">Configuração fiscal salva.</Alert>}
      <div>
        <Button type="submit" loading={save.isPending}>
          Salvar
        </Button>
      </div>
    </form>
  );
}
