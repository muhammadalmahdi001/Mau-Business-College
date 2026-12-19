FROM python:3.12-slim
WORKDIR /app/backend
COPY vbl/backend/requirements-security.txt ./
RUN pip install --no-cache-dir -r requirements-security.txt
COPY vbl/backend ./
RUN useradd -r -u 10001 vbl && mkdir -p /data && chown vbl /data
USER vbl
ENV PYTHONDONTWRITEBYTECODE=1 VBL_TRUST_PROXY=1 VBL_DB=/data/vbl.db
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD python3 -c "import urllib.request,sys;sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health',timeout=2).status==200 else 1)"
CMD ["python3", "-m", "vbl.api.wsgi", "--host", "0.0.0.0", "--port", "8000"]
