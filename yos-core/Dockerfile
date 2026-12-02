# Build stage
FROM node:20-alpine AS builder
WORKDIR /app

# Install OpenSSL for Prisma
RUN apk add --no-cache openssl

COPY yos-core/package*.json ./
COPY yos-core/prisma ./prisma/
RUN npm ci

COPY yos-core/src ./src
COPY yos-core/tsconfig.json ./
RUN npx prisma generate
RUN npm run build || true

# Production stage
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# Install OpenSSL for Prisma
RUN apk add --no-cache openssl

COPY yos-core/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma

EXPOSE 3001
CMD ["node", "dist/src/server.js"]
