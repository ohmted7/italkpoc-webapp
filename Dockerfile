FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY client/package*.json ./client/
RUN npm --prefix client install

COPY . .
RUN npm --prefix client run build

ENV NODE_ENV=production
EXPOSE 3001

CMD ["node", "server/index.js"]
