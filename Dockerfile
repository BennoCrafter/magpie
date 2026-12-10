# the web UI: Solid + TypeScript, built to web/dist
FROM node:22-slim AS web
WORKDIR /web
RUN corepack enable
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY web ./
RUN pnpm build

FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py ./
COPY services services
COPY --from=web /web/dist web/dist
ARG VERSION=dev
ENV MAGPIE_VERSION=$VERSION MAGPIE_DATA=/app/data PORT=8000 PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["python", "server.py"]
