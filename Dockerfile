FROM node:22-slim

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN useradd -m -u 1000 appuser

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY next.config.ts tsconfig.json postcss.config.mjs next-env.d.ts ./
COPY public ./public
COPY src ./src

RUN mkdir -p /app/data && npm run build && chown -R appuser:appuser /app

USER appuser

EXPOSE 3000

CMD ["sh", "-c", "npx next start -H 0.0.0.0 -p ${PORT:-3000}"]
