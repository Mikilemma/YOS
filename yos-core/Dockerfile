# Build frontend (Next.js)
FROM node:20-alpine AS frontend-builder
WORKDIR /app/yos-web

COPY yos-web/package*.json ./
RUN npm ci

COPY yos-web/ ./
RUN YOS_MOBILE=1 npm run build

# Build backend (Express)
FROM node:20-alpine AS backend-builder
WORKDIR /app/yos-core

# Install OpenSSL for Prisma
RUN apk add --no-cache openssl

COPY yos-core/package*.json ./
COPY yos-core/prisma ./prisma/
RUN npm ci

COPY yos-core/src ./src
COPY yos-core/tsconfig.json ./
RUN npx prisma generate
RUN npm run build

# Production stage
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# Install OpenSSL for Prisma
RUN apk add --no-cache openssl

# Copy backend
COPY yos-core/package*.json ./
COPY --from=backend-builder /app/yos-core/node_modules ./node_modules
COPY --from=backend-builder /app/yos-core/dist ./dist
COPY --from=backend-builder /app/yos-core/prisma ./prisma

# Copy frontend build output to be served by backend
COPY --from=frontend-builder /app/yos-web/out ./public

# Initialize database and seed demo data
RUN npm run prisma:push || true
RUN npm run prisma:seed || true

EXPOSE 3001
CMD ["node", "dist/src/server.js"]
