FROM node:24-bookworm-slim AS node_runtime
FROM python:3.12-slim-bookworm
COPY --from=node_runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node_runtime /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && useradd --system --uid 10001 --create-home appuser
WORKDIR /app
COPY omega/package.json omega/package-lock.json ./omega/
RUN npm ci --prefix omega --omit=dev
COPY omega/*.mjs omega/*.py omega/*.js omega/*.css ./omega/
COPY agent.py llm_agent.py resume_evaluation.py ./
COPY web/ ./web/
COPY reports/public_metrics.json ./reports/public_metrics.json
ENV PYTHON=python3 PYTHONUTF8=1 PYTHONIOENCODING=utf-8
USER appuser
EXPOSE 10000
CMD ["node", "omega/cloud-server.mjs"]
