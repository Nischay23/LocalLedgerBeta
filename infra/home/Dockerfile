ARG BASE
FROM ${BASE}
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 JARVIS_PROFILE=private CREDENTIALS_DIRECTORY=/run/credentials
COPY node_modules ./node_modules
COPY .next ./.next
COPY public ./public
COPY package.json *.cjs ./
COPY infra/start.mjs infra/edge.mjs infra/web-lock.mjs infra/smoke.mjs ./infra/
COPY home/*.mjs ./home/
USER 1:999
ENTRYPOINT ["node"]
CMD ["home/web.mjs"]
