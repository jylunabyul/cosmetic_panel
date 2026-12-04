FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node package.json server.mjs analytics.mjs report-engine.mjs ./
COPY --chown=node:node public ./public
USER node
EXPOSE 3000
CMD ["node", "--use-env-proxy", "server.mjs"]
