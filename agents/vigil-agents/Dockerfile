FROM python:3.13-slim
WORKDIR /app
COPY . .
# Editable install: the code finds ./fixtures relative to the source tree.
RUN pip install --no-cache-dir -e .
ENV VIGIL_DATA_DIR=/data \
    VIGIL_CONFIG_DIR=/data/config
CMD ["vigil", "serve", "--host", "0.0.0.0", "--port", "8100"]
