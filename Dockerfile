FROM node:26.15.1-trixie-slim@sha256:733cc443cf6497f7bbaa3e522c0367f36a806b53713eae68cbc28bfbc5e8849b AS base
RUN npm install -g npm@12.2.3 --ignore-scripts --no-audit --no-fund && npm cache clean --force

FROM base AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY src ./src
COPY public ./public
COPY scripts/build.mjs scripts/launch-images.mjs ./scripts/
RUN npm run build

FROM base AS assembly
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
    mkdir -p /runtime/usr/share/doc/libeccodes-tools /runtime/var/lib/dpkg/status.d; \
    cp /tmp/grib/usr/share/doc/libeccodes-tools/copyright /runtime/usr/share/doc/libeccodes-tools/; \
    dpkg-deb -f libeccodes-tools_*.deb > /runtime/var/lib/dpkg/status.d/libeccodes-tools; \
    rm -rf /tmp/grib libeccodes-tools_*.deb /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev && npm cache clean --force && mkdir /data && chown node:node /data
# Stage only the decoder, its data and the libraries absent from distroless.
# Retain Debian package records and copyright notices for inventory scans.
RUN set -eux; \
    mkdir -p /runtime/var/lib/dpkg/status.d; \
    for pkg in libatomic1 libaec0 libeccodes0 libeccodes-data libopenjp2-7 libpng16-16t64; do \
      dpkg-query -s "$pkg" > "/runtime/var/lib/dpkg/status.d/$pkg"; \
      cp -L --parents "/usr/share/doc/$pkg/copyright" /runtime; \
    done; \
    cp -L --parents /usr/lib/*/libatomic.so.1 /usr/lib/*/libaec.so.0 /usr/lib/*/libeccodes.so.0 \
      /usr/lib/*/libopenjp2.so.7 /usr/lib/*/libpng16.so.16 /runtime; \
    cp -r --parents /usr/share/eccodes /runtime; \
    cp --parents /usr/local/bin/grib_get_data /usr/local/bin/node /runtime

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 DATABASE_PATH=/data/reentry.sqlite
WORKDIR /app
COPY --from=assembly /runtime/ /
COPY --from=assembly --chown=1000:1000 /data /data
COPY --from=assembly /app/ ./
COPY --from=build --chmod=u=rwX,go=rX /app/dist ./dist
COPY --chmod=u=rwX,go=rX server ./server
COPY --chmod=u=rwX,go=rX src/app/router.js ./src/app/router.js
COPY --chmod=u=rwX,go=rX src/domain ./src/domain
COPY --chmod=u=rwX,go=rX src/features/journal/edition-list.js src/features/journal/archive-view.js src/features/journal/language.js ./src/features/journal/
COPY --chmod=u=rwX,go=rX src/features/calculator/model.js src/features/calculator/view.js ./src/features/calculator/
COPY --chmod=u=rwX,go=rX src/shared ./src/shared
COPY --chmod=u=rwX,go=rX scripts/backup.mjs scripts/restore.mjs scripts/prepare-journal-edition.mjs ./scripts/
COPY --chmod=u=rwX,go=rX content/journal ./content/journal
USER 1000:1000
RUN ["node", "--input-type=module", "-e", "await import('./server/app.js'); await (await import('sharp')).default({create:{width:1,height:1,channels:3,background:'white'}}).png().toBuffer()"]
RUN ["grib_get_data", "-V"]
VOLUME /data
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD ["node", "-e", "fetch('http://127.0.0.1:4173/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server/index.js"]
