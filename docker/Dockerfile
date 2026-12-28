# docker/Dockerfile: the application image, built in stages: the test image for docker-compose.test.yml, the source
# image for docker-compose.local.yml, and the runtime image with the web, worker, and migrate roles. For amd64 and
# arm64, each built on a machine of its own architecture (docker/build-image.sh). The last stages are the browser
# demo's image (docker/build-demo-image.sh), apart from the runtime image.

# base: Bun, the package manager and runtime (docs/decisions/322-bun.md), and its unprivileged `bun` user. Keep the
# version in step with package.json's packageManager.
FROM oven/bun:1.4.3-slim AS base
# CHECKPOINT_DISABLE stops the Prisma CLI's update check, and NEXT_TELEMETRY_DISABLED Next.js's usage reports: outbound
# calls SPEC Section 9 doesn't allow.
ENV CHECKPOINT_DISABLE=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    CI=true
# /data is where the data volume mounts (backups, and from M4 photos). Owned by `bun` here, so the local stack's empty
# named volume takes that owner when first mounted and web and the worker can write to it; runtime makes its own.
RUN mkdir /app /data && chown bun:bun /app /data
USER bun
WORKDIR /app

# deps: every dependency, installed from the lockfile. Only the manifests are copied, so this layer is rebuilt only
# when dependencies change. Every workspace package's package.json must be listed here.
FROM base AS deps
COPY --chown=bun:bun package.json bun.lock bunfig.toml ./
COPY --chown=bun:bun apps/web/package.json apps/web/
COPY --chown=bun:bun apps/worker/package.json apps/worker/
COPY --chown=bun:bun packages/core/package.json packages/core/
COPY --chown=bun:bun packages/shared/package.json packages/shared/
RUN bun install --frozen-lockfile

# postgres: where the Postgres client tools come from. Its tag is the server version the stacks run, so pg_dump always
# matches the server.
FROM postgres:18.6-trixie AS postgres

# source: the repository on top of the dependencies, with the Prisma Client generated. The build stage starts from it,
# the test stage repeats its steps (below), and docker-compose.local.yml runs it with source changes synced in.
FROM deps AS source
COPY --chown=bun:bun . .
RUN bun run generate
# lantern-admin (OPS-7) on PATH, so `docker compose -f docker-compose.local.yml exec worker lantern-admin ...` works;
# it runs the admin bundle the local worker builds (apps/worker/dist/admin.mjs).
COPY --chmod=755 docker/lantern-admin /usr/local/bin/lantern-admin

# test-tools: the dependencies with the Postgres client tools the backup test runs (it dumps a database with the backup
# job and restores it with pg_restore, OPS-1). The tools and their libraries come from the same places as in the
# runtime stage, so the test exercises the same pg_dump. Below the source copy, so a commit that changes only source
# reuses these layers rather than running apt-get again (docs/decisions/1087-checks-stack.md).
FROM deps AS test-tools
USER root
# NOTE: not pinned to package versions, as in the runtime stage: Debian drops superseded versions from its mirrors.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends libgssapi-krb5-2 libldap2 libreadline8t64 \
    && rm -rf /var/lib/apt/lists/*
RUN --mount=type=bind,from=postgres,source=/usr/lib,target=/mnt/postgres-lib \
    cp -P /mnt/postgres-lib/"$(uname -m)"-linux-gnu/libpq.so.5* /usr/lib/"$(uname -m)"-linux-gnu/
COPY --from=postgres /usr/lib/postgresql/18/bin/pg_dump /usr/lib/postgresql/18/bin/pg_restore \
    /usr/lib/postgresql/18/bin/psql /usr/local/bin/
RUN pg_dump --version && pg_restore --version
USER bun

# test: what docker-compose.test.yml runs: every check, with the development dependencies and the tools above. The
# source stage's steps, repeated on top of test-tools, since the source stage stays on deps alone: the build stage and
# the local stack don't need the tools.
FROM test-tools AS test
COPY --chown=bun:bun . .
RUN bun run generate
COPY --chmod=755 docker/lantern-admin /usr/local/bin/lantern-admin
CMD ["scripts/run-checks.sh"]

# migrate-deps: the migrate role's dependencies, @app/core's production packages without peers (better-auth's optional
# peers would add Next.js and React), for its Prisma CLI: a second install from the same lockfile into a workspace
# holding only the manifests, Prisma's config, and the schema. On `deps`, not on the source, so a commit that changes
# neither the lockfile nor the schema reuses this layer, whose 130 MB is then neither pushed nor pulled again
# (docs/decisions/1094-stable-layers.md). Bun's cache from the deps stage has every package, so it fetches none. Bun
# links packages into node_modules/.bun with relative links, so the runtime stage keeps this layout. NOTE: Bun has no
# `pnpm deploy`; this replaces it (docs/decisions/322-bun.md).
FROM deps AS migrate-deps
COPY --chown=bun:bun packages/core/prisma7.config.ts packages/core/
COPY --chown=bun:bun packages/core/prisma packages/core/prisma/
RUN mkdir -p /app/out/migrate \
    && cp --parents package.json bun.lock bunfig.toml apps/web/package.json apps/worker/package.json \
       packages/shared/package.json packages/core/package.json packages/core/prisma7.config.ts /app/out/migrate/ \
    && cp -R packages/core/prisma /app/out/migrate/packages/core/ \
    && cd /app/out/migrate && bun install --production --frozen-lockfile --filter @app/core --omit peer

# worker-native: the worker's one package that can't be bundled: sharp, a native module, for photo processing (PHO-2),
# with the packages it loads: its glibc binary and libvips for the build's architecture (x64 or arm64, as
# `process.arch` names it), detect-libc, semver, and @img/colour. They're copied out of Bun's store, links
# dereferenced, into one flat node_modules beside the bundles, where `import("sharp")` finds them; the musl builds and
# types are left out. The store holds one sharp, the catalog's, which the first check enforces. On `deps`, as above.
FROM deps AS worker-native
RUN cd /app/node_modules/.bun && set -- sharp@* && [ "$#" -eq 1 ] && cpu=$(bun -p process.arch) \
    && mkdir -p /app/out/worker/node_modules/@img \
    && cp -RL "$1/node_modules/sharp" "$1/node_modules/detect-libc" "$1/node_modules/semver" \
       /app/out/worker/node_modules/ \
    && cp -RL "$1/node_modules/@img/colour" "$1/node_modules/@img/sharp-linux-$cpu" \
       "$1/node_modules/@img/sharp-libvips-linux-$cpu" /app/out/worker/node_modules/@img/

# build: the production build of the web app (Next.js standalone output) and the worker bundles.
FROM source AS build
# Baked into the web build and reported by /healthz, so a deploy can confirm which build is live (OPS-2). Declared
# after the source is copied, so changing them reuses the layers above.
ARG APP_VERSION=dev
ARG APP_BUILD_SHA=unknown
# 1 skips Next.js's type check (next.config.ts): docker/build-image.sh passes it for the arm64 image only, which builds
# a commit that CI's checks and the amd64 image already verify (docs/decisions/1287-arm64-build-only.md).
ARG LANTERN_SKIP_TYPE_CHECK=
# 1 makes the browser's source maps (TEL-4): docker/build-image.sh passes it for a release's images, both platforms, so
# their chunks are the same. The maps, with the chunks they map, are kept in /app/source-maps for the source-maps
# stage, which the release uploads to GlitchTip, and taken out of everything the web serves
# (docs/decisions/1875-source-maps.md).
ARG LANTERN_SOURCE_MAPS=
RUN bun run build \
  && mkdir -p /app/source-maps \
  && if [ "$LANTERN_SOURCE_MAPS" = 1 ]; then cp -R apps/web/.next/static /app/source-maps/static; fi \
  && find apps/web/.next/static apps/web/.next/standalone/apps/web/.next/static -name '*.map' -delete

# source-maps: a release's browser source maps beside their chunks, which release.yml uploads to GlitchTip (TEL-4).
# Never part of an image; empty unless the build had LANTERN_SOURCE_MAPS=1.
FROM scratch AS source-maps
COPY --from=build /app/source-maps/ /

# runtime: the published image. No build tools or development dependencies, and the application files belong to
# root, so the app can't modify its own code. docker/entrypoint.sh runs the role named by the command.
FROM oven/bun:1.4.3-slim AS runtime
# Libraries the Postgres client tools need that the slim image lacks: Kerberos and LDAP for libpq, readline for psql.
# NOTE: not pinned to package versions: Debian drops superseded versions from its mirrors, so a pin would break the
# build at the next security update. The base image tag fixes the Debian release.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends libgssapi-krb5-2 libldap2 libreadline8t64 \
    && rm -rf /var/lib/apt/lists/*
# pg_dump for the migrate role's backup, and psql and pg_restore for restores. libpq comes from the same image because
# the tools need the version they were built with; Debian's is older. It's in the platform's library folder, named
# after the machine (x86_64-linux-gnu, aarch64-linux-gnu).
RUN --mount=type=bind,from=postgres,source=/usr/lib,target=/mnt/postgres-lib \
    cp -P /mnt/postgres-lib/"$(uname -m)"-linux-gnu/libpq.so.5* /usr/lib/"$(uname -m)"-linux-gnu/
COPY --from=postgres /usr/lib/postgresql/18/bin/pg_dump /usr/lib/postgresql/18/bin/pg_restore \
    /usr/lib/postgresql/18/bin/psql /usr/local/bin/
# Fails the build if a library the tools need is missing, rather than the first upgrade that takes a backup.
RUN pg_dump --version && pg_restore --version && psql --version

ENV NODE_ENV=production \
    CHECKPOINT_DISABLE=1 \
    NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
# The layers that change only with the dependencies or the schema first, then the ones every commit changes, so a
# commit's image differs from the last one only in those (docs/decisions/1094-stable-layers.md). Copies from another
# stage keep their owner (bun), hence the explicit --chown.
# The migrate role: core's manifest, Prisma config, schema, and migrations, beside the store its node_modules links
# into.
COPY --from=migrate-deps --chown=root:root /app/out/migrate/node_modules migrate/node_modules/
COPY --from=migrate-deps --chown=root:root /app/out/migrate/packages/core migrate/packages/core/
COPY --from=worker-native --chown=root:root /app/out/worker/node_modules worker/node_modules/
# The entrypoint, the helper that hands it the database's connection for psql and pg_dump, and the health check.
COPY docker/entrypoint.sh docker/libpq-env.mjs docker/healthcheck.mjs ./
# lantern-admin (OPS-7), the operator's command line, on PATH: `docker compose exec worker lantern-admin <command>`.
# It runs worker/admin.mjs, bundled beside the worker.
COPY --chmod=755 docker/lantern-admin /usr/local/bin/lantern-admin
# The standalone output mirrors the repository layout: web/apps/web/server.js, with the node_modules it traced.
COPY --from=build --chown=root:root /app/apps/web/.next/standalone web/
COPY --from=build --chown=root:root /app/apps/worker/dist/ worker/
# No source map is among the files the web serves (TEL-4): the build fails if one slipped through.
RUN if find web/apps/web/.next/static -name '*.map' | grep . >&2; then \
      echo "A browser source map is in the image" >&2; exit 1; fi
# The only places the app writes: Next.js's cache, and the data directory (photos, backups, exports).
RUN mkdir web/apps/web/.next/cache /data && chown bun:bun web/apps/web/.next/cache /data

# Last, so a new version or SHA rebuilds nothing above.
ARG APP_VERSION=dev
ARG APP_BUILD_SHA=unknown
# The release track the image was built for: `next` for a beta's tag, `stable` for everything else, as
# docker/build-image.sh passes it. The update check reads it at runtime to choose which releases to offer, so it's set
# in the environment rather than baked into the web build (docs/decisions/1469-beta-releases.md).
ARG APP_CHANNEL=stable
ENV APP_CHANNEL=${APP_CHANNEL}
# The source is the public mirror, which links the image to it on GHCR (docs/deploy.md, "The public mirror"). The
# description, address, and license replace the Bun base image's own, which the image would otherwise carry.
LABEL org.opencontainers.image.title="Lantern" \
      org.opencontainers.image.description="Lantern Home, the family hub that lives in your home" \
      org.opencontainers.image.url="https://lanternhome.org" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.source="https://github.com/lantern-home-gh/lantern-web" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_BUILD_SHA}"

USER bun
# The web role's default port (APP_PORT).
EXPOSE 3000
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["web"]

# demo-build: the browser demo's static files (SITE-6, `bun run build:demo`): the app's bundle with the demo's page,
# and Lantern's server as a worker script with PGlite's and Prisma's WebAssembly (docs/decisions/1292-browser-demo.md).
# On the source stage, so it shares the dependencies and the generated client with the runtime image's build, and a
# runner that built that image starts warm. The build's /healthz.json reports the commit, for deploy.yml's check.
FROM source AS demo-build
ARG APP_VERSION=dev
ARG APP_BUILD_SHA=unknown
# The demo's build skips Next.js's type check: the runtime image's amd64 build checks the same commit.
ENV LANTERN_SKIP_TYPE_CHECK=1
RUN cd apps/web && bun run build:demo \
    && printf '{"version":"%s","sha":"%s"}\n' "$APP_VERSION" "$APP_BUILD_SHA" > dist/demo/healthz.json
# Compressed once here, so Caddy serves each file's .gz instead of compressing 15 MB of WebAssembly per visitor.
RUN find apps/web/dist/demo -type f \( -name '*.js' -o -name '*.wasm' -o -name '*.data' -o -name '*.html' \
      -o -name '*.css' -o -name '*.txt' -o -name '*.json' -o -name '*.map' \) -exec gzip -9 --keep {} +

# demo: the demo's published image: Caddy serving those files on port 8080 as nobody, and nothing else, since the demo
# runs in the visitor's browser (docker/demo.Caddyfile, deploy/demo-compose.yml).
FROM caddy:2.11.6-alpine AS demo
# NOTE: the official image gives caddy a file capability for ports below 1024, which a container with every
# capability dropped and no-new-privileges can't run at all; port 8080 needs none, so it goes.
RUN setcap -r /usr/bin/caddy
COPY docker/demo.Caddyfile /etc/caddy/Caddyfile
COPY --from=demo-build /app/apps/web/dist/demo /srv
# Caddy's own state goes to /tmp, which the compose file mounts as tmpfs, so the root file system can stay read-only.
ENV XDG_CONFIG_HOME=/tmp XDG_DATA_HOME=/tmp
# The commit, as on the runtime image: deploy.yml's demo job reads it from the demo's tag, to tell whether the tag
# already names a later commit (docs/decisions/1383-demo-follows-revision.md). Declared here, so a new commit changes
# only this metadata.
ARG APP_BUILD_SHA=unknown
LABEL org.opencontainers.image.revision="${APP_BUILD_SHA}"
USER 65534:65534
EXPOSE 8080
