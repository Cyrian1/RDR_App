CREATE TABLE users (
  id            uuid PRIMARY KEY,
  pseudo_lookup bytea NOT NULL UNIQUE,          -- HMAC du pseudo normalisé
  pseudo_enc    bytea NOT NULL,
  password_hash text NOT NULL,
  keep_history  boolean NOT NULL DEFAULT false,
  last_login_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff (
  id                uuid PRIMARY KEY,
  role              text NOT NULL CHECK (role IN ('specialist', 'admin')),
  status            text NOT NULL CHECK (status IN ('pending', 'approved', 'refused', 'suspended')),
  email             text NOT NULL UNIQUE,
  password_hash     text NOT NULL,
  full_name         text NOT NULL,
  display_name      text NOT NULL,              -- seul nom montré aux usagers
  structure         text NOT NULL,
  job               text NOT NULL,
  totp_secret_enc   bytea,
  totp_confirmed_at timestamptz,
  totp_last_step    bigint NOT NULL DEFAULT 0,  -- un code ne sert qu'une fois
  available         boolean NOT NULL DEFAULT true,
  last_seen_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  checks            text[] NOT NULL DEFAULT '{}',
  decision_note     text,
  decided_at        timestamptz,
  decided_by        uuid REFERENCES staff(id)
);

CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,                 -- SHA-256 du jeton ; le jeton n'est jamais stocké
  kind       text NOT NULL CHECK (kind IN ('visitor', 'staff')),
  user_id    uuid REFERENCES users(id) ON DELETE CASCADE,
  staff_id   uuid REFERENCES staff(id) ON DELETE CASCADE,
  mfa        boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON sessions (staff_id);
CREATE INDEX ON sessions (user_id);

CREATE TABLE chats (
  id               uuid PRIMARY KEY,
  session_hash     bytea UNIQUE,                -- chat en cours de cette session ; NULL une fois rangé
  user_id          uuid REFERENCES users(id) ON DELETE CASCADE, -- rempli seulement si l'usager garde le chat
  staff_id         uuid REFERENCES staff(id),
  status           text NOT NULL CHECK (status IN ('waiting', 'active', 'closed')),
  priority         smallint NOT NULL,           -- 0 ça va, 1 pas bien, 2 urgent
  minor            boolean NOT NULL DEFAULT false,
  details_enc      bytea NOT NULL,              -- pseudo, sujet, état, nom affiché du spécialiste
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  visitor_seen_at  timestamptz NOT NULL DEFAULT now(),
  closed_at        timestamptz
);
CREATE INDEX ON chats (status, priority DESC, created_at);
CREATE INDEX ON chats (user_id);
-- Une seule séance à la fois par spécialiste, garanti par la base.
CREATE UNIQUE INDEX one_active_chat_per_staff ON chats (staff_id) WHERE status = 'active';

CREATE TABLE messages (
  id       uuid PRIMARY KEY,
  chat_id  uuid NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  seq      integer NOT NULL,
  sender   text NOT NULL CHECK (sender IN ('visitor', 'staff', 'system')),
  body_enc bytea NOT NULL,
  UNIQUE (chat_id, seq)
);

-- Compteurs mensuels sans lien avec un chat ni une personne.
CREATE TABLE stats (
  month date NOT NULL,
  kind  text NOT NULL,
  value text NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (month, kind, value)
);

-- Accès des spécialistes et administrateurs. Jamais de pseudo, de sujet ni de message.
CREATE TABLE audit (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  actor_id  uuid REFERENCES staff(id) ON DELETE SET NULL,
  action    text NOT NULL,
  target_id uuid REFERENCES staff(id) ON DELETE SET NULL
);
