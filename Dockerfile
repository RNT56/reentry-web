FROM node:26.15.1-trixie-slim@sha256:733cc443cf6497f7bbaa3e522c0367f36a806b53713eae68cbc28bfbc5e8849b AS base
RUN npm install -g npm@12.2.3 --ignore-scripts --no-audit --no-fund && npm cache clean --force

FROM base AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY src ./src
COPY public ./public
COPY scripts/build.mjs ./scripts/build.mjs
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 DATABASE_PATH=/data/reentry.sqlite
WORKDIR /app
# Only grib_get_data is needed. The full tools package also pulls in NetCDF and HDF5.
RUN set -eux; \
    apt-get update; \
    DEBIAN_FRONTEND=noninteractive apt-get upgrade -y; \
    apt-get install -y --no-install-recommends libeccodes0; \
    cd /tmp; \
    apt-get download libeccodes-tools; \
    dpkg-deb -x libeccodes-tools_*.deb /tmp/grib; \
    install -m 755 /tmp/grib/usr/bin/grib_get_data /usr/local/bin/; \
    grib_get_data -F "%.2f" /usr/share/eccodes/samples/regular_ll_sfc_grib2.tmpl >/dev/null; \
    rm -rf /tmp/grib libeccodes-tools_*.deb /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev && npm cache clean --force && mkdir /data && chown node:node /data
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
