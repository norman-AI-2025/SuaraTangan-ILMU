FROM python:3.12-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    CUDA_VISIBLE_DEVICES=-1

WORKDIR /app

# MediaPipe loads GLES/EGL even when inference runs on the CPU.
# OpenCV and sounddevice also need these runtime libraries on Linux.
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgles2 libegl1 libgl1 libglib2.0-0 libportaudio2 \
    libsm6 libxext6 libxrender1 \
    && rm -rf /var/lib/apt/lists/*

COPY ml/requirements.txt ml/requirements.txt
RUN pip install -r ml/requirements.txt

COPY ml/ ml/
COPY engine/ engine/

EXPOSE 10000
CMD ["sh", "-c", "exec python ml/web_api.py --port \"${PORT:-10000}\""]
