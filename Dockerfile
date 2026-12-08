# Single-service image for demo/production deploys: the API serves the built
# frontend from /app/public and the API itself under /api (WebSocket at /ws).
FROM node:20-alpine AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:20-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci
COPY backend/ ./
RUN npx prisma generate && npm run build
COPY --from=web /web/dist ./public
ENV NODE_ENV=production FRONTEND_DIST=/app/public PORT=10000
EXPOSE 10000
CMD ["sh", "-c", "npx prisma migrate deploy && npm run seed && if [ \"$DEMO_MODE\" = true ]; then npm run seed:demo || true; fi && node dist/server.js"]
