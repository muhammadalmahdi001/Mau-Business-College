# S.I.L.A.S. - one image, many roles (gateway | platform | models | chat | knowledge | edu | worker)
FROM python:3.12-slim AS base
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-swa postgresql-client curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt requirements-prod.txt ./
RUN pip install -r requirements-prod.txt
# Hugging Face stack is optional: build with --build-arg WITH_HF=1 on the model node
ARG WITH_HF=0
COPY requirements-hf.txt ./
RUN if [ "$WITH_HF" = "1" ]; then pip install -r requirements-hf.txt; fi
COPY silas ./silas
COPY scripts ./scripts
COPY models.manifest.json ./
RUN useradd -r -u 10001 silas && mkdir -p /data /models && chown -R silas /data /models /app
USER silas
EXPOSE 8800
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -fsS http://localhost:${PORT:-8800}/api/v1/health/live || exit 1
ENTRYPOINT ["python", "-m", "silas.services.runner"]
CMD ["serve", "--service", "all", "--port", "8800"]
