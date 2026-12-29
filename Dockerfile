FROM rust:1-bookworm AS builder
WORKDIR /work
COPY Cargo.toml Cargo.lock ./
COPY crates/ crates/
RUN cargo build --release --locked --bin synthamint-api --bin migrate-collaboration

FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl libssl3 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /work/target/release/synthamint-api /work/target/release/migrate-collaboration /usr/local/bin/
USER 65532:65532
ENV SYNTHA_BIND=0.0.0.0:3100
EXPOSE 3100
HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
    CMD ["curl","--fail","--silent","http://127.0.0.1:3100/health"]
CMD ["synthamint-api"]
