FROM python:3.13.9-slim-bookworm AS builder

ENV VIRTUAL_ENV=/opt/venv \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1
RUN python -m venv "$VIRTUAL_ENV"
ENV PATH="$VIRTUAL_ENV/bin:$PATH"
COPY pyproject.toml README.md /src/
COPY vigil /src/vigil
WORKDIR /src
RUN pip install --upgrade pip && pip install .

FROM python:3.13.9-slim-bookworm AS runtime

ENV VIRTUAL_ENV=/opt/venv \
    PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    VIGIL_DATA_DIR=/var/lib/vigil \
    VIGIL_CONFIG_DIR=/var/lib/vigil/config
RUN groupadd --system vigil && useradd --system --gid vigil --home-dir /app vigil && mkdir -p /var/lib/vigil && chown -R vigil:vigil /var/lib/vigil
WORKDIR /app
COPY --from=builder /opt/venv /opt/venv
COPY --chown=vigil:vigil fixtures ./fixtures
USER vigil
EXPOSE 8100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8100/ready', timeout=3)"]
CMD ["uvicorn", "vigil.api.app:app", "--host", "0.0.0.0", "--port", "8100", "--no-server-header"]
