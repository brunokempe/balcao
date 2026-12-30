import type { NfceSigner } from '../../application/ports/gateways.ts';
import type { FiscalSecrets } from '../../domain/fiscal/document.ts';
import { buildCancellation } from '../../domain/fiscal/events.ts';
import { NFE_NAMESPACE } from '../../domain/fiscal/nfce.ts';
import { el, serialize } from '../../domain/fiscal/xml.ts';
import { openCertificate } from './certificate.ts';
import { signNfce } from './nfce-document.ts';
import { signElement } from './signer.ts';

const certificateOf = (secrets: Pick<FiscalSecrets, 'certificateBase64' | 'certificatePassword'>) =>
  openCertificate(Buffer.from(secrets.certificateBase64, 'base64'), secrets.certificatePassword);

export const nfceSigner: NfceSigner = {
  inspectCertificate(secrets) {
    const { cnpj, validUntil } = certificateOf(secrets);
    return { cnpj, validUntil };
  },
  sign(draft, secrets, cscId) {
    return signNfce(draft, certificateOf(secrets), { id: cscId, token: secrets.cscToken });
  },
  signCancellation(event, secrets) {
    const infEvento = buildCancellation(event);
    const { signature } = signElement(infEvento, certificateOf(secrets));
    return serialize(
      el(
        'evento',
        [infEvento, signature],
        [
          ['xmlns', NFE_NAMESPACE],
          ['versao', '1.00'],
        ],
      ),
    );
  },
};
