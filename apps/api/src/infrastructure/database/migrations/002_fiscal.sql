-- NFC-e emitida pelo próprio Balcão, direto na Sefaz.

-- Dados fiscais da peça (NCM, CFOP, CSOSN...), definidos pelo contador. JSON; NULL = sem dados.
ALTER TABLE products ADD COLUMN taxes TEXT;

CREATE TABLE fiscal_settings (
  store_id TEXT PRIMARY KEY REFERENCES stores (id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL,
  environment INTEGER NOT NULL CHECK (environment IN (1, 2)),
  series INTEGER NOT NULL CHECK (series BETWEEN 1 AND 889),
  emitter TEXT NOT NULL,
  csc_id TEXT NOT NULL,
  -- Token do CSC, certificado .pfx e senha, cifrados com AES-256-GCM (chave fora do banco).
  secrets TEXT,
  certificate_cnpj TEXT,
  certificate_valid_until TEXT,
  updated_at TEXT NOT NULL
) STRICT;

-- Numeração por loja, ambiente e série: produção e homologação não dividem números.
CREATE TABLE fiscal_sequences (
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  environment INTEGER NOT NULL,
  series INTEGER NOT NULL,
  next_number INTEGER NOT NULL,
  PRIMARY KEY (store_id, environment, series)
) STRICT;

-- Cada XML fica guardado: a loja precisa mantê-los por 5 anos.
CREATE TABLE nfce_documents (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  sale_id TEXT NOT NULL,
  environment INTEGER NOT NULL,
  series INTEGER NOT NULL,
  number INTEGER NOT NULL,
  access_key TEXT NOT NULL,
  emission_type INTEGER NOT NULL,
  status TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  xml TEXT NOT NULL,
  protocol_xml TEXT,
  protocol_number TEXT,
  status_code TEXT,
  status_message TEXT,
  qr_code_url TEXT NOT NULL,
  lookup_url TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  authorized_at TEXT,
  canceled_at TEXT,
  cancel_xml TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  UNIQUE (store_id, sale_id),
  UNIQUE (store_id, environment, series, number)
) STRICT;
CREATE INDEX nfce_documents_pending ON nfce_documents (status) WHERE status = 'contingency';
