FROM node:22-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
COPY shared/package.json shared/
# Vite builds the client and tsx runs the server. Both are dev dependencies.
RUN npm ci --include=dev --replace-registry-host=always --no-audit --no-fund

COPY tsconfig*.json ./
COPY shared/src shared/src
COPY server/src server/src
COPY client/index.html client/vite.config.ts client/
COPY client/src client/src
COPY client/public client/public
RUN npm run build

ENV NODE_ENV=production
USER node
CMD ["node", "--import", "tsx", "server/src/index.ts"]
