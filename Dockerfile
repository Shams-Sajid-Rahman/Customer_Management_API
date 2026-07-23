# Node.js LTS on Alpine — small image, current LTS (20.x) matching local dev.
FROM node:20-alpine

# System packages:
# - openssl + libc6-compat: required by Prisma's query engine on Alpine (musl).
# - netcat-openbsd: provides `nc -z` used by the entrypoint to wait for MySQL.
RUN apk add --no-cache openssl libc6-compat netcat-openbsd

WORKDIR /app

# Install dependencies first, in their own layer, so code changes don't bust the
# npm cache. We install ALL deps (including devDependencies) because the Prisma
# CLI — used at container start for `prisma db push` — is a devDependency.
# npm ci installs exactly what's in package-lock.json for reproducible builds.
COPY package*.json ./
RUN npm ci

# Copy the schema and generate the Prisma Client for THIS image's platform
# (linux-musl). Doing this before copying the rest of the source keeps the
# generate step cached unless the schema changes. `generate` needs only the
# schema file, not a live database connection.
COPY prisma ./prisma
RUN npx prisma generate

# Copy the rest of the application source.
COPY . .

# Normalize line endings (the entrypoint may be authored on Windows with CRLF,
# which would break the /bin/sh shebang) and make it executable.
RUN sed -i 's/\r$//' docker-entrypoint.sh && chmod +x docker-entrypoint.sh

# Document the port the app listens on (actual mapping is done in compose).
EXPOSE 3000

# The entrypoint waits for MySQL, syncs the schema, then execs the server.
CMD ["./docker-entrypoint.sh"]
