FROM node:22-alpine
WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY server.js ./
RUN mkdir -p sessions

EXPOSE 4001
CMD ["node", "server.js"]
