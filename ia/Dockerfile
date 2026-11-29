# Serviço das IAs do RevCode: os 3 modelos treinados (llama-server, em CPU) + a API de geração e auditoria.
FROM python:3.12-slim

# llama-server do mesmo build usado para validar os modelos (llama.cpp b11717, CPU x64).
# As bibliotecas do llama.cpp vêm no pacote; do sistema ele pede libgomp, libstdc++, libssl e libgcc.
ARG LLAMA_BUILD=b11717
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates libgomp1 libstdc++6 \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /opt/llama \
 && curl -fsSL "https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_BUILD}/llama-${LLAMA_BUILD}-bin-ubuntu-x64.tar.gz" \
    | tar -xz -C /opt/llama --strip-components=1 \
 && test -x /opt/llama/llama-server

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN chmod +x entrypoint.sh

ENV PYTHONIOENCODING=utf-8 LD_LIBRARY_PATH=/opt/llama
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=40 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/v1/saude', timeout=4)" || exit 1
CMD ["./entrypoint.sh"]
