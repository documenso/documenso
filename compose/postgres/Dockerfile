# Temporary workaround: rebuild gosu with a patched Go toolchain.
# postgres:17.10 (and current postgres:18) ship gosu 1.19 built with Go 1.24.6,
# which Trivy flags for multiple HIGH stdlib CVEs (fixed in Go >= 1.25.12).
# Upstream still downloads the release binary and has not rebuilt gosu yet
# (see docker-library/postgres#1323; tianon/gosu latest remains 1.19 / Go 1.24.6).
# Remove this builder stage once official postgres/gosu ships a binary built with
# a patched Go version.
FROM golang:1.27.4-bookworm AS gosu-builder

ARG GOSU_VERSION=1.19

RUN git clone --depth 1 --branch "${GOSU_VERSION}" https://github.com/tianon/gosu.git /src/gosu \
    && cd /src/gosu \
    && CGO_ENABLED=0 go build -trimpath -ldflags="-d -w" -buildvcs=false -o /gosu .

# Keep PostgreSQL exactly on 17.11
FROM postgres:17.12

USER 0

# Replace the gosu inherited from postgres:17.10 (Go 1.24.6) with the rebuilt binary.
COPY --from=gosu-builder /gosu /usr/local/bin/gosu

RUN chmod +x /usr/local/bin/gosu \
    && gosu --version \
    && gosu nobody true

# Install AWS CLI and other tools
RUN apt-get update \
    && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends \
        awscli \
        curl \
        gzip \
    && rm -rf /var/lib/apt/lists/*

# Copy maintenance scripts and make them executable (numeric UIDs for Hadolint DL3066)
COPY maintenance/_sourced /usr/local/bin/
RUN chmod +x /usr/local/bin/*

# Official postgres image UID/GID 999
USER 999:999
