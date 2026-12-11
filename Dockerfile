FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY public ./public
COPY scripts/build.mjs ./scripts/build.mjs
RUN npm run build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 DATABASE_PATH=/data/reentry.sqlite
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libeccodes-tools && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force && mkdir /data && chown node:node /data
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node server ./server
COPY --chown=node:node src/app/router.js ./src/app/router.js
COPY --chown=node:node src/domain ./src/domain
COPY --chown=node:node src/features/journal/edition-list.js src/features/journal/archive-view.js src/features/journal/language.js ./src/features/journal/
COPY --chown=node:node src/features/calculator/model.js src/features/calculator/view.js ./src/features/calculator/
COPY --chown=node:node src/shared ./src/shared
COPY --chown=node:node scripts/backup.mjs scripts/prepare-journal-edition.mjs ./scripts/
COPY --chown=node:node content/journal ./content/journal
RUN node --input-type=module -e "await import('./server/app.js')"
USER node
VOLUME /data
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:4173/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server/index.js"]
