CREATE TABLE synthamint_fuji_ranges (
    height bigint PRIMARY KEY,
    block_hash text NOT NULL,
    supply bigint NOT NULL CHECK (supply >= 0)
);

CREATE TABLE synthamint_fuji_mints (
    tx_hash text NOT NULL,
    log_index bigint NOT NULL,
    height bigint NOT NULL,
    checkpoint bigint NOT NULL REFERENCES synthamint_fuji_ranges(height) ON DELETE CASCADE,
    token_id bigint NOT NULL UNIQUE CHECK (token_id > 0),
    metadata_uri text,
    PRIMARY KEY(tx_hash, log_index),
    CHECK (height <= checkpoint)
);
