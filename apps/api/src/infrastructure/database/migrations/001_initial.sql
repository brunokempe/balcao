-- Toda tabela de dados de loja tem store_id, e os índices únicos valem dentro de cada loja.

CREATE TABLE stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  next_barcode INTEGER NOT NULL DEFAULT 1,
  next_sale_number INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'cashier'))
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
) STRICT;

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  search_text TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  active INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX products_by_store ON products (store_id, name);

CREATE TABLE variants (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  sku TEXT NOT NULL COLLATE NOCASE,
  barcode TEXT NOT NULL,
  size TEXT NOT NULL,
  color TEXT NOT NULL,
  stock INTEGER NOT NULL CHECK (stock >= 0),
  UNIQUE (store_id, sku),
  UNIQUE (store_id, barcode)
) STRICT;
CREATE INDEX variants_by_product ON variants (product_id);

CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  client_id TEXT NOT NULL,
  status TEXT NOT NULL,
  method TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  items_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  -- Retrato completo da venda; as colunas acima existem para filtros e totais.
  snapshot TEXT NOT NULL,
  UNIQUE (store_id, number),
  UNIQUE (store_id, client_id)
) STRICT;
CREATE INDEX sales_by_date ON sales (store_id, created_at);

CREATE TABLE stock_movements (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL,
  size TEXT NOT NULL,
  color TEXT NOT NULL,
  kind TEXT NOT NULL,
  change INTEGER NOT NULL,
  stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
  reference TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX stock_movements_by_date ON stock_movements (store_id, created_at);
CREATE INDEX stock_movements_by_variant ON stock_movements (store_id, variant_id, created_at);

-- Eventos de integração já aplicados: o mesmo evento reenviado devolve o resultado guardado.
CREATE TABLE external_events (
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  movement_id TEXT NOT NULL,
  shortfall INTEGER NOT NULL,
  PRIMARY KEY (store_id, idempotency_key)
) STRICT;

CREATE TABLE integration_keys (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT
) STRICT;
