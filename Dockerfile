FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY scripts ./scripts
COPY src ./src
COPY static ./static
RUN chown -R node:node /app
ENV PORT=8080
EXPOSE 8080
USER node
# builds once at start, then again at minute 7 of every hour, and serves dist/
CMD ["node", "scripts/serve.mjs", "--rebuild-hourly"]
