FROM oven/bun:1-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
ENV HUB_BIND=0.0.0.0 PORT=8080
EXPOSE 8080
USER bun
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/_healthz || exit 1
CMD ["bun", "src/main.ts"]
