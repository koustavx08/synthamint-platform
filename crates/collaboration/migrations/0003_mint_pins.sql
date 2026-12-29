CREATE TABLE synthamint_mint_pins (
 session_id uuid PRIMARY KEY REFERENCES synthamint_sessions(id) ON DELETE CASCADE,
 uri text NOT NULL UNIQUE
);
