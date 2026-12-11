FROM node:22-bookworm-slim
WORKDIR /app
COPY packages/askone-mcp/package*.json ./
RUN npm ci --omit=dev
COPY packages/askone-mcp/src ./src
USER node
CMD ["node", "src/index.js"]
