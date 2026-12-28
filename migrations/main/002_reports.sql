-- Signalements des usagers. La clé du texte porte l'identifiant du signalement, celle de la copie
-- du chat porte copy_id : la copie peut ainsi être détruite avant le reste.
CREATE TABLE reports (
  id          uuid PRIMARY KEY,
  code_lookup bytea NOT NULL UNIQUE,            -- HMAC du numéro de suivi, jamais stocké en clair
  reason      text NOT NULL,
  staff_id    uuid REFERENCES staff(id) ON DELETE SET NULL,
  note_enc    bytea NOT NULL,
  copy_id     uuid,                             -- rempli seulement si l'usager accepte de joindre l'échange
  copy_enc    bytea,
  reply_enc   bytea,
  created_at  timestamptz NOT NULL DEFAULT now(),
  closed_at   timestamptz
);
