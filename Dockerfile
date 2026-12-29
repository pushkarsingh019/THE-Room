# The room for a computer that is not a Mac. compose.yaml adds HTTPS and the relay for calls; docs/setup-server.md says how to use it.
FROM oven/bun:1.3.14-slim AS build
WORKDIR /room
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun scripts/build.ts

FROM oven/bun:1.3.14-slim
# heif-dec opens the pictures an iPhone takes, for browsers that cannot (src/server/pictures.ts)
RUN apt-get update && apt-get install -y --no-install-recommends libheif-examples libheif-plugin-libde265 && rm -rf /var/lib/apt/lists/*
WORKDIR /room
# the server needs no packages: only its own source, and what was built
COPY --from=build /room/dist dist
COPY package.json ./
COPY src/server src/server
COPY src/shared src/shared
RUN mkdir /data && chown bun:bun /data
ENV ROOM_DATA=/data ROOM_HOST=0.0.0.0
VOLUME /data
USER bun
EXPOSE 4477 4478
HEALTHCHECK --interval=60s --timeout=5s \
  CMD ["bun", "-e", "process.exit((await fetch('http://127.0.0.1:4477/healthz')).ok ? 0 : 1)"]
CMD ["bun", "src/server/main.ts"]
