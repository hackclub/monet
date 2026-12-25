# The app runs on Node. Bun installs packages and runs the commands.
FROM oven/bun:1.4.5-alpine AS bun

FROM node:24-alpine AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Needs no secrets and no database. The server checks both when it starts.
RUN bun run build \
  && bun build commands/*.ts --target=bun --outdir=.commands

FROM node:24-alpine
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/.commands ./commands
USER node
EXPOSE 3000
CMD ["node", "server.js"]
