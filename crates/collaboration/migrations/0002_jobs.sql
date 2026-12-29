CREATE TABLE synthamint_jobs (
    id uuid PRIMARY KEY,
    owner_digest bytea NOT NULL,
    status text NOT NULL CHECK (status IN ('pending','ready','failed')),
    output jsonb,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((status = 'ready') = (output IS NOT NULL))
);
CREATE INDEX synthamint_jobs_created ON synthamint_jobs (created_at);
ALTER TABLE synthamint_sessions ADD COLUMN generation_started timestamptz;
