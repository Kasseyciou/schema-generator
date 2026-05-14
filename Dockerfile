FROM node:22-slim

WORKDIR /app

COPY package.json ./
COPY server.mjs ./
COPY public ./public

ENV NODE_ENV=production
ENV HOST=0.0.0.0

EXPOSE 5173

CMD ["node", "server.mjs"]
