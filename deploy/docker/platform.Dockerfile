FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
COPY packages ./packages
COPY services ./services
COPY apps/viz-web/dist ./apps/viz-web/dist
RUN npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund
EXPOSE 4400
CMD ["npx","tsx","services/demo-host/src/main.ts"]
