FROM node:22-slim AS web
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY backend ./backend
RUN pip install --no-cache-dir fastapi "uvicorn[standard]" pydantic pyyaml
COPY --from=web /app/frontend/dist ./frontend/dist
WORKDIR /app/backend
ENV UNIVERSE_LOG_DB=/tmp/flight_log.sqlite3
EXPOSE 8000
CMD ["uvicorn", "universe_api.main:app", "--host", "0.0.0.0", "--port", "8000"]
