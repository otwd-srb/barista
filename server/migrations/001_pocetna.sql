-- Radi na PostgreSQL 10 i novijim verzijama. ID vrednosti pravi aplikacija.
CREATE TABLE companies (
  id uuid PRIMARY KEY, name text NOT NULL, pib text, reg_no text, address text, email text, phone text,
  plan text NOT NULL DEFAULT 'TRIAL' CHECK (plan IN ('TRIAL','PAID')),
  onboarded boolean NOT NULL DEFAULT false, activated_at timestamptz, layout_notified_at timestamptz, layout_reason text,
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE users (
  id uuid PRIMARY KEY, company_id uuid REFERENCES companies(id),
  role text NOT NULL CHECK (role IN ('SUPER_ADMIN','OWNER','MANAGER','WAITER')),
  name text NOT NULL, email text NOT NULL, password_hash text,
  status text NOT NULL DEFAULT 'INVITED' CHECK (status IN ('INVITED','ACTIVE','DEACTIVATED')),
  email_verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'SUPER_ADMIN') = (company_id IS NULL)), UNIQUE (company_id, id));
CREATE UNIQUE INDEX users_email ON users (lower(email));

CREATE TABLE tokens (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), kind text NOT NULL CHECK (kind IN ('INVITE','VERIFY','RESET')),
  token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX tokens_user ON tokens (user_id, kind);

CREATE TABLE sessions (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), token_hash text NOT NULL UNIQUE,
  last_used_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE venues (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), name text NOT NULL, address text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (company_id, id), UNIQUE (company_id, name));
CREATE TABLE locations (
  id uuid PRIMARY KEY, company_id uuid NOT NULL, venue_id uuid NOT NULL, name text NOT NULL, is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (company_id, id), UNIQUE (venue_id, name),
  FOREIGN KEY (company_id, venue_id) REFERENCES venues (company_id, id));
CREATE TABLE user_venues (
  company_id uuid NOT NULL, user_id uuid NOT NULL, venue_id uuid NOT NULL, PRIMARY KEY (user_id, venue_id),
  FOREIGN KEY (company_id, user_id) REFERENCES users (company_id, id), FOREIGN KEY (company_id, venue_id) REFERENCES venues (company_id, id));

CREATE TABLE units (id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), name text NOT NULL, UNIQUE (company_id, id), UNIQUE (company_id, name));
CREATE TABLE groups (id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), name text NOT NULL, UNIQUE (company_id, id), UNIQUE (company_id, name));
CREATE TABLE articles (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), code text NOT NULL, name text NOT NULL, barcode text,
  unit_id uuid NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id), UNIQUE (company_id, code), FOREIGN KEY (company_id, unit_id) REFERENCES units (company_id, id));
CREATE UNIQUE INDEX articles_barcode ON articles (company_id, barcode) WHERE barcode IS NOT NULL;
CREATE TABLE article_groups (
  company_id uuid NOT NULL, article_id uuid NOT NULL, group_id uuid NOT NULL, PRIMARY KEY (article_id, group_id),
  FOREIGN KEY (company_id, article_id) REFERENCES articles (company_id, id), FOREIGN KEY (company_id, group_id) REFERENCES groups (company_id, id));
CREATE TABLE opening_stock (
  company_id uuid NOT NULL, venue_id uuid NOT NULL, article_id uuid NOT NULL, quantity numeric(14,3) NOT NULL CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (venue_id, article_id),
  FOREIGN KEY (company_id, venue_id) REFERENCES venues (company_id, id), FOREIGN KEY (company_id, article_id) REFERENCES articles (company_id, id));
CREATE TABLE location_articles (
  company_id uuid NOT NULL, location_id uuid NOT NULL, article_id uuid NOT NULL, PRIMARY KEY (location_id, article_id),
  FOREIGN KEY (company_id, location_id) REFERENCES locations (company_id, id), FOREIGN KEY (company_id, article_id) REFERENCES articles (company_id, id));

CREATE TABLE count_lists (id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (company_id, id), UNIQUE (company_id, name));
CREATE TABLE count_list_items (
  company_id uuid NOT NULL, list_id uuid NOT NULL, article_id uuid NOT NULL, PRIMARY KEY (list_id, article_id),
  FOREIGN KEY (company_id, list_id) REFERENCES count_lists (company_id, id) ON DELETE CASCADE, FOREIGN KEY (company_id, article_id) REFERENCES articles (company_id, id));

-- Popis čuva nazive iz trenutka popisa, pa kasnije izmene kataloga ne menjaju istoriju.
CREATE TABLE counts (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), venue_id uuid NOT NULL, venue_name text NOT NULL, list_id uuid, name text NOT NULL,
  status text NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED','IN_PROGRESS','COMPLETED','LOCKED')),
  venue_comment text NOT NULL DEFAULT '', company_comment text NOT NULL DEFAULT '', created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, completed_at timestamptz, completed_by uuid REFERENCES users(id), locked_at timestamptz, locked_by uuid REFERENCES users(id),
  UNIQUE (company_id, id), FOREIGN KEY (company_id, venue_id) REFERENCES venues (company_id, id),
  FOREIGN KEY (list_id) REFERENCES count_lists (id) ON DELETE SET NULL);
CREATE INDEX counts_company ON counts (company_id, created_at DESC);
CREATE TABLE count_locations (
  id uuid PRIMARY KEY, company_id uuid NOT NULL, count_id uuid NOT NULL, location_id uuid NOT NULL, name text NOT NULL, user_id uuid,
  status text NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','ACTIVE','DONE')), comment text NOT NULL DEFAULT '', done_at timestamptz,
  UNIQUE (count_id, location_id), UNIQUE (count_id, id), FOREIGN KEY (company_id, count_id) REFERENCES counts (company_id, id),
  FOREIGN KEY (company_id, location_id) REFERENCES locations (company_id, id), FOREIGN KEY (company_id, user_id) REFERENCES users (company_id, id));
CREATE INDEX count_locations_user ON count_locations (user_id);
CREATE TABLE count_items (
  count_id uuid NOT NULL REFERENCES counts(id), article_id uuid NOT NULL REFERENCES articles(id), code text NOT NULL, name text NOT NULL, barcode text, unit text NOT NULL, groups text NOT NULL DEFAULT '',
  opening numeric(14,3), added_by uuid REFERENCES users(id), PRIMARY KEY (count_id, article_id));
CREATE TABLE count_entries (
  count_id uuid NOT NULL, count_location_id uuid NOT NULL, article_id uuid NOT NULL, quantity numeric(14,3) NOT NULL CHECK (quantity >= 0), comment text NOT NULL DEFAULT '',
  user_id uuid NOT NULL REFERENCES users(id), client_at timestamptz NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (count_location_id, article_id),
  FOREIGN KEY (count_id, count_location_id) REFERENCES count_locations (count_id, id), FOREIGN KEY (count_id, article_id) REFERENCES count_items (count_id, article_id));
CREATE INDEX count_entries_count ON count_entries (count_id);
-- Svaka radnja sa telefona. Isti op_id se izvršava samo jednom, a sve ranije količine ostaju u istoriji.
CREATE TABLE count_ops (
  op_id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), count_id uuid, count_location_id uuid, user_id uuid NOT NULL REFERENCES users(id), device_id text,
  type text NOT NULL, article_id uuid, quantity numeric(14,3), previous numeric(14,3), comment text, result text NOT NULL, client_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX count_ops_count ON count_ops (count_id, created_at);

CREATE TABLE imports (id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), user_id uuid NOT NULL REFERENCES users(id), kind text NOT NULL, rows integer NOT NULL, created integer NOT NULL, updated integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE notifications (id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), user_id uuid NOT NULL REFERENCES users(id), title text NOT NULL, body text NOT NULL DEFAULT '', link text NOT NULL DEFAULT '', read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX notifications_user ON notifications (user_id, created_at DESC);
CREATE TABLE feedback (id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), user_id uuid NOT NULL REFERENCES users(id), role text NOT NULL, text text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE audit_log (id bigserial PRIMARY KEY, company_id uuid, user_id uuid, action text NOT NULL, entity text, entity_id text, data jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX audit_company ON audit_log (company_id, id DESC);
CREATE TABLE product_events (id bigserial PRIMARY KEY, company_id uuid, user_id uuid, type text NOT NULL, value integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX product_events_type ON product_events (type, created_at);
CREATE TABLE error_log (id bigserial PRIMARY KEY, source text NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);
INSERT INTO settings VALUES ('trial', '{"freeCounts": 10}'), ('layout', '{"mode": "ANY", "counts": 10, "months": 6}');
