FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    EASYOCR_MODULE_PATH=/opt/easyocr

RUN apt-get update \
    && apt-get install -y --no-install-recommends libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Bake Arabic + English EasyOCR weights into the image for 100% offline runtime.
RUN mkdir -p /opt/easyocr \
    && python -c "import easyocr; easyocr.Reader(['ar', 'en'], gpu=False, model_storage_directory='/opt/easyocr', download_enabled=True)"

COPY app.py .

EXPOSE 4202
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "4202", "--no-access-log"]
