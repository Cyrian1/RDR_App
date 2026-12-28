CREATE TABLE chat_keys (
  chat_id     uuid PRIMARY KEY,
  wrapped_key bytea NOT NULL
);
