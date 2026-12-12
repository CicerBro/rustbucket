# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS frontend
WORKDIR /build

COPY package.json package-lock.json ./
RUN npm ci

COPY vite.config.ts tsconfig.json ./
COPY resources/ resources/
COPY public/ public/
RUN npm run build

FROM rust:alpine3.24@sha256:18f976945a72e7862f00f6aa3b3c96e4abb0db4316dbb098498b0eb1b936c915 AS backend
WORKDIR /opt/rustbucket-build
ENV HOME=/opt/rustbucket-home
ARG RUSTUP_TOOLCHAIN=nightly-2026-12-12

RUN apk add --no-cache binutils ca-certificates zip
COPY rust-toolchain.toml ./
RUN rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --no-self-update

COPY Cargo.toml Cargo.lock build.rs ./
COPY scripts/build-release.sh scripts/
COPY database/ database/
COPY resources/ resources/
COPY src/ src/
COPY --from=frontend /build/public/ public/
RUN cp /etc/ssl/certs/ca-certificates.crt . \
    && zip -0 -q -r container-assets.zip public resources/views ca-certificates.crt \
    && RUSTBUCKET_CONTAINER_ASSETS="$PWD/container-assets.zip" ./scripts/build-release.sh --features container

FROM scratch
LABEL org.opencontainers.image.source="https://github.com/CicerBro/rustbucket"
COPY --chown=10001:10001 --from=backend /opt/rustbucket-build/target/release/rustbucket /app/rustbucket
USER 10001:10001
WORKDIR /app/storage/app
WORKDIR /app/storage/logs
WORKDIR /app/tmp
WORKDIR /app

ENV APP_NAME=Rustbucket APP_ENV=production APP_DEBUG=false APP_URL=http://localhost:8000 \
    LOG_CHANNEL=stderr SESSION_DRIVER=database CACHE_STORE=database QUEUE_CONNECTION=database \
    SERVER_HOST=0.0.0.0 SERVER_PORT=8000 INERTIA_SSR=false \
    TMPDIR=/app/tmp SSL_CERT_FILE=/app/ca-certificates.crt

EXPOSE 8000
ENTRYPOINT ["/app/rustbucket"]
CMD ["container:serve"]
