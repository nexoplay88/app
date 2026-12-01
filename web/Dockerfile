FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --chown=node:node package.json build.mjs dev.mjs ./
COPY --chown=node:node public/ ./public/
COPY --chown=node:node source/ ./source/
RUN chown node:node /app
USER node
RUN node build.mjs

ENV NODE_ENV=production HOST=0.0.0.0 PORT=4177
EXPOSE 4177
CMD ["node", "dev.mjs"]
