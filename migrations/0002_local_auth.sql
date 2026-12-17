CREATE TABLE local_credentials (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO users (id, keycloak_sub, email, display_name, role)
VALUES ('local-admin', 'local:admin', 'admin@local', '本地管理员', 'admin');

INSERT INTO local_credentials (user_id, username, password_hash, must_change_password)
VALUES (
  'local-admin',
  'admin',
  'pbkdf2_sha256$310000$P2v-edoivg1LpwDMqRDL9Q$eqk10oNc5kkpX9u82rRPj4H9QC2vP218aSnvfOybZXM',
  1
);
