# The page
FROM node:24-alpine AS page
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --ignore-scripts --workspace client
COPY client client
RUN npm run build

# The libraries that the server needs, without the ones for testing
FROM node:24-alpine AS libraries
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --ignore-scripts --omit=dev --workspace server

FROM node:24-alpine
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=libraries /app/node_modules node_modules
COPY --from=page /app/client/dist client/dist
COPY server/package.json server/
COPY server/src server/src
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=20s \
  CMD ["node", "-e", "fetch(`http://localhost:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/src/index.js"]
