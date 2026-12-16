FROM rust:1-bookworm AS builder
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --locked --release

FROM debian:bookworm-slim
RUN mkdir /state && chown 10001:10001 /state
COPY --from=builder /build/target/release/acs-workspace /usr/local/bin/
ENV ACS_BIND=0.0.0.0:4190 ACS_DB=/state/grants.sqlite
USER 10001:10001
CMD ["acs-workspace"]
