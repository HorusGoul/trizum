# syntax = docker/dockerfile:1

ARG BASE_IMAGE=debian:trixie-slim
ARG LITESTREAM_VERSION=0.5.2
ARG VITE_PLUS_VERSION=1.11.1
FROM ${BASE_IMAGE} AS build
ARG TARGETARCH
ARG VITE_PLUS_VERSION

LABEL fly_launch_runtime="Node.js"

# Set production environment
ENV NODE_ENV="production"

# Node 26.15.1 shipped before its Docker image. Verify the official binaries
# against the release SHASUMS256.txt before running Node in either stage.
COPY .node-version /tmp/.node-version
RUN set -eu; \
    apt-get update -qq; \
    apt-get install --no-install-recommends -y build-essential ca-certificates curl git libatomic1 pkg-config python-is-python3; \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives; \
    case "$TARGETARCH" in \
      amd64) arch=x64; sha256=1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd ;; \
      arm64) arch=arm64; sha256=445cbe20f8dd106dabd470c81bcb0f7758684dac81dc2b68dffcb8af6de927b5 ;; \
      *) echo "Unsupported Node.js architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    version="$(cat /tmp/.node-version)"; \
    curl -fsSL --retry 3 "https://nodejs.org/dist/v$version/node-v$version-linux-$arch.tar.gz" -o /tmp/node.tar.gz; \
    echo "$sha256  /tmp/node.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/node.tar.gz -C /usr/local --strip-components=1 --no-same-owner; \
    rm /tmp/node.tar.gz; \
    test "$(node --version)" = "v$version"; \
    npm install -g vite-plus@${VITE_PLUS_VERSION}

WORKDIR /app

# Copy workspace configuration files from monorepo root
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches

# Match pnpm's packages/* workspace glob, preserving each manifest's directory.
# New packages are included automatically without invalidating this layer for source edits.
COPY --parents packages/*/package.json ./

# CI mode allows prepare hooks to skip local agent setup in the image.
RUN npm install -g "$(node -p 'require("./package.json").packageManager')" && \
    CI=true vp install --frozen-lockfile

# Copy all package sources after dependencies are installed.
COPY packages ./packages

# Build workspace packages needed by the server runtime
RUN vp run --filter @trizum/logging build

# Pack the server and migrator as a standalone Node module
WORKDIR /app/packages/server
RUN vp pack
RUN node scripts/copy-profiler.ts /app/runtime-node-modules

# Normalize target-specific native packages into a stable path for runtime COPY.
RUN set -eux; \
    case "$TARGETARCH" in \
      amd64) libsql_arch="x64" ;; \
      arm64) libsql_arch="arm64" ;; \
      *) echo "Unsupported TARGETARCH for @libsql native package: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    mkdir -p /app/runtime-node-modules/@libsql; \
    libsql_dir="$(find /app/node_modules/.pnpm -path "*/node_modules/@libsql/linux-${libsql_arch}-gnu" -type d | head -n 1)"; \
    if [ -z "$libsql_dir" ]; then \
      echo "Could not find @libsql/linux-${libsql_arch}-gnu in node_modules" >&2; \
      exit 1; \
    fi; \
    cp -a "$libsql_dir" "/app/runtime-node-modules/@libsql/linux-${libsql_arch}-gnu"

# Runtime base - Node.js without pnpm or Vite+
FROM ${BASE_IMAGE} AS runtime-base

ENV NODE_ENV="production"

WORKDIR /app

RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y ca-certificates libatomic1 && \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives

COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY packages/server/entrypoint.sh ./entrypoint.sh
COPY packages/server/drizzle ./drizzle
COPY --from=build /app/packages/server/build/ ./build/
COPY --from=build /app/runtime-node-modules ./node_modules

RUN chmod +x ./entrypoint.sh

# Expose port
EXPOSE 3000

CMD ["/app/entrypoint.sh"]

# Local runtime image without Litestream for smoke testing.
FROM runtime-base AS runtime-local

# Production runtime image with Litestream replication.
FROM runtime-base AS runtime

ARG LITESTREAM_VERSION
ARG TARGETARCH

RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y wget && \
    case "$TARGETARCH" in \
      amd64) litestream_arch="x86_64" ;; \
      arm64) litestream_arch="arm64" ;; \
      *) echo "Unsupported TARGETARCH for Litestream: $TARGETARCH" >&2; exit 1 ;; \
    esac && \
    wget -O litestream.deb "https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-${LITESTREAM_VERSION}-linux-${litestream_arch}.deb" && \
    dpkg -i litestream.deb && \
    rm litestream.deb && \
    rm -rf /var/lib/apt/lists /var/cache/apt/archives

COPY packages/server/litestream.yml ./litestream.yml
