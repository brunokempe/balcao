import type { DatabaseSync } from 'node:sqlite';
import type { FiscalRepository } from '../../application/ports/repositories.ts';
import type { FiscalSecrets, NfceDocument, NfceStatus } from '../../domain/fiscal/document.ts';
import type { Environment } from '../../domain/fiscal/nfce.ts';
import type { SecretBox } from '../security/secret-box.ts';

interface SettingsRow {
  store_id: string;
  enabled: number;
  environment: number;
  series: number;
  emitter: string;
  csc_id: string;
  secrets: string | null;
  certificate_cnpj: string | null;
  certificate_valid_until: string | null;
  updated_at: string;
}

interface DocumentRow {
  id: string;
  store_id: string;
  sale_id: string;
  environment: number;
  series: number;
  number: number;
  access_key: string;
  emission_type: number;
  status: string;
  total_cents: number;
  xml: string;
  protocol_xml: string | null;
  protocol_number: string | null;
  status_code: string | null;
  status_message: string | null;
  qr_code_url: string;
  lookup_url: string;
  issued_at: string;
  authorized_at: string | null;
  canceled_at: string | null;
  cancel_xml: string | null;
  attempts: number;
}

const toDocument = (row: DocumentRow): NfceDocument => ({
  id: row.id,
  storeId: row.store_id,
  saleId: row.sale_id,
  environment: row.environment as Environment,
  series: row.series,
  number: row.number,
  accessKey: row.access_key,
  emissionType: row.emission_type as 1 | 9,
  status: row.status as NfceStatus,
  totalCents: row.total_cents,
  xml: row.xml,
  protocolXml: row.protocol_xml,
  protocolNumber: row.protocol_number,
  statusCode: row.status_code,
  statusMessage: row.status_message,
  qrCodeUrl: row.qr_code_url,
  lookupUrl: row.lookup_url,
  issuedAt: row.issued_at,
  authorizedAt: row.authorized_at,
  canceledAt: row.canceled_at,
  cancelXml: row.cancel_xml,
  attempts: row.attempts,
});

export function makeFiscalRepository(db: DatabaseSync, box: SecretBox): FiscalRepository {
  const settingsRow = (storeId: string) =>
    db.prepare('SELECT * FROM fiscal_settings WHERE store_id = ?').get(storeId) as
      SettingsRow | undefined;
  const documents = (sql: string, ...params: (string | number)[]) =>
    (db.prepare(sql).all(...params) as unknown as DocumentRow[]).map(toDocument);

  return {
    async getSettings(storeId) {
      const row = settingsRow(storeId);
      if (!row) return null;
      return {
        storeId: row.store_id,
        enabled: row.enabled === 1,
        environment: row.environment as Environment,
        series: row.series,
        emitter: JSON.parse(row.emitter),
        cscId: row.csc_id,
        certificate: row.certificate_valid_until
          ? { cnpj: row.certificate_cnpj, validUntil: row.certificate_valid_until }
          : null,
        updatedAt: row.updated_at,
      };
    },

    async getSecrets(storeId) {
      const sealed = settingsRow(storeId)?.secrets;
      return sealed ? (JSON.parse(box.open(sealed)) as FiscalSecrets) : null;
    },

    async saveSettings(settings, secrets) {
      db.prepare(
        `INSERT INTO fiscal_settings (store_id, enabled, environment, series, emitter, csc_id, secrets,
           certificate_cnpj, certificate_valid_until, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (store_id) DO UPDATE SET enabled = excluded.enabled,
           environment = excluded.environment, series = excluded.series, emitter = excluded.emitter,
           csc_id = excluded.csc_id, secrets = coalesce(excluded.secrets, fiscal_settings.secrets),
           certificate_cnpj = excluded.certificate_cnpj,
           certificate_valid_until = excluded.certificate_valid_until, updated_at = excluded.updated_at`,
      ).run(
        settings.storeId,
        Number(settings.enabled),
        settings.environment,
        settings.series,
        JSON.stringify(settings.emitter),
        settings.cscId,
        secrets ? box.seal(JSON.stringify(secrets)) : null,
        settings.certificate?.cnpj ?? null,
        settings.certificate?.validUntil ?? null,
        settings.updatedAt,
      );
    },

    async nextNumber(storeId, environment, series) {
      const row = db
        .prepare(
          `INSERT INTO fiscal_sequences (store_id, environment, series, next_number) VALUES (?, ?, ?, 2)
           ON CONFLICT (store_id, environment, series) DO UPDATE SET next_number = next_number + 1
           RETURNING next_number - 1 AS number`,
        )
        .get(storeId, environment, series) as { number: number };
      return row.number;
    },

    async findBySale(storeId, saleId) {
      return (
        documents(
          'SELECT * FROM nfce_documents WHERE store_id = ? AND sale_id = ?',
          storeId,
          saleId,
        )[0] ?? null
      );
    },

    async listBySales(storeId, saleIds) {
      return documents(
        'SELECT * FROM nfce_documents WHERE store_id = ? AND sale_id IN (SELECT value FROM json_each(?))',
        storeId,
        JSON.stringify(saleIds),
      );
    },

    async save(document) {
      db.prepare(
        `INSERT INTO nfce_documents (id, store_id, sale_id, environment, series, number, access_key,
           emission_type, status, total_cents, xml, protocol_xml, protocol_number, status_code,
           status_message, qr_code_url, lookup_url, issued_at, authorized_at, canceled_at, cancel_xml, attempts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET access_key = excluded.access_key,
           emission_type = excluded.emission_type, status = excluded.status, xml = excluded.xml,
           protocol_xml = excluded.protocol_xml, protocol_number = excluded.protocol_number,
           status_code = excluded.status_code, status_message = excluded.status_message,
           qr_code_url = excluded.qr_code_url, issued_at = excluded.issued_at,
           authorized_at = excluded.authorized_at, canceled_at = excluded.canceled_at,
           cancel_xml = excluded.cancel_xml, attempts = excluded.attempts
         WHERE nfce_documents.store_id = excluded.store_id`,
      ).run(
        document.id,
        document.storeId,
        document.saleId,
        document.environment,
        document.series,
        document.number,
        document.accessKey,
        document.emissionType,
        document.status,
        document.totalCents,
        document.xml,
        document.protocolXml,
        document.protocolNumber,
        document.statusCode,
        document.statusMessage,
        document.qrCodeUrl,
        document.lookupUrl,
        document.issuedAt,
        document.authorizedAt,
        document.canceledAt,
        document.cancelXml,
        document.attempts,
      );
    },

    async pendingContingency(limit) {
      return documents(
        "SELECT * FROM nfce_documents WHERE status = 'contingency' ORDER BY issued_at LIMIT ?",
        limit,
      );
    },
  };
}
