FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY server/ server/
COPY src/ src/
COPY public/ public/
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=4175 ODDSTILE_AUTH_DB=/app/.data/accounts.sqlite
RUN mkdir -p /app/.data && chown node:node /app/.data
COPY --from=build /app/dist dist/
COPY --from=build /app/server server/
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
EXPOSE 4175
USER node
CMD ["node", "server/start.js"]
