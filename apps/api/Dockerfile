# Build a partir da raiz do monorepo:
#   docker build -f apps/api/Dockerfile -t opta-api .
FROM node:26-alpine AS build
RUN npm i -g pnpm@12.26.0
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @opta/shared build \
 && pnpm --filter @opta/api build \
 && pnpm --filter @opta/api deploy --prod /out

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
# Pasta das fotos (volume "uploads" no compose), gravável pelo usuário node
RUN mkdir -p /app/storage/uploads && chown -R node:node /app/storage
USER node
EXPOSE 3333
CMD ["node", "dist/main.js"]
