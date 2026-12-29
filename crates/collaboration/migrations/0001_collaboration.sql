CREATE TABLE synthamint_sessions (
    id uuid PRIMARY KEY,
    host_digest bytea NOT NULL CHECK (octet_length(host_digest) = 32),
    guest_digest bytea CHECK (octet_length(guest_digest) = 32),
    snapshot jsonb NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX synthamint_sessions_expiry ON synthamint_sessions (expires_at);

CREATE TABLE synthamint_challenges (
    id uuid PRIMARY KEY,
    wallet bytea NOT NULL CHECK (octet_length(wallet) = 20),
    join_id uuid,
    expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '5 minutes')
);
CREATE INDEX synthamint_challenges_expiry ON synthamint_challenges (expires_at);
