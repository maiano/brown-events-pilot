# Keep the base tag in sync with .node-version. The build checks the pin.
FROM node:24.22.3-bookworm-slim AS base
WORKDIR /app

FROM base AS build
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
COPY .node-version package.json package-lock.json ./
RUN test "$(node -p 'process.versions.node')" = "$(cat .node-version)" && npm ci
COPY tsconfig.json tsconfig.build.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src
RUN npm run prisma:generate && npm run build

FROM build AS prepare
USER node
CMD ["sh", "-ec", "npm run db:deploy && npm run seed:demo"]

FROM base AS production-dependencies
COPY package.json package-lock.json ./
# Prisma Client declares the migration CLI and TypeScript as optional peers.
RUN npm ci --omit=dev --omit=optional --omit=peer

FROM base AS runtime
ENV NODE_ENV=production PORT=80
COPY package.json ./
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 80
CMD ["node", "dist/main.js"]
