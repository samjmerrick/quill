# Quill: the app, its server and PocketBase in one. Serves plain HTTP on 8000 and keeps everything in /data.
# Everything is built on the building machine, whatever it builds for: only PocketBase and Node differ between processors.
FROM --platform=$BUILDPLATFORM node:22-slim AS build
ARG TARGETARCH
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY session/ session/
RUN mkdir -p /out/bin /data && mv "$(node session/pocketbase.mjs /tmp/pocketbase "$TARGETARCH")" /out/bin/pocketbase \
  # The certificates Node trusts, for PocketBase to reach a sign-in service (OIDC_ISSUER) with.
  && node -e "process.stdout.write(require('tls').rootCertificates.join('\n') + '\n')" > /out/ca-certificates.crt
COPY . .
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production DATA_DIR=/data QUILL_HOME=/app
WORKDIR /app
COPY --from=build /out/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build --chown=node:node /data /data
COPY --from=build /out/bin bin/
COPY LICENSE THIRD_PARTY.md ./
COPY --chmod=755 bin/quill /usr/local/bin/quill
COPY session/ session/
COPY pocketbase/ pocketbase/
COPY --from=build /src/dist-server server/
COPY --from=build /src/dist dist/
USER node
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --retries=6 --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["quill", "serve"]
