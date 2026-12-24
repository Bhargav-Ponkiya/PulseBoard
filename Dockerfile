# syntax=docker/dockerfile:1
# One image for every backend target. The default runs all four services in one
# container (free hosting); pass --build-arg APP=api-gateway | ingestor-service |
# alert-service | poller-service to build one of them on its own.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY libs ./libs
COPY apps ./apps
ARG APP=runtime
RUN npx nest build ${APP} && mv dist/apps/${APP} dist/app

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist/app ./dist
COPY package.json ./
USER node
EXPOSE 3001
# Node runs as PID 1 and handles SIGTERM itself: consumers drain before exit.
CMD ["node", "dist/main.js"]
