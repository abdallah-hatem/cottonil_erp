import os
import re
from statistics import median
from typing import Any

import cv2
import easyocr
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile

MAX_BYTES = 8 * 1024 * 1024
ARABIC_RE = re.compile(r"[\u0600-\u06FF]")

app = FastAPI(title="Cottonil Local OCR", docs_url=None, redoc_url=None)
reader = easyocr.Reader(
    ["ar", "en"],
    gpu=False,
    model_storage_directory=os.environ.get("EASYOCR_MODULE_PATH", "/opt/easyocr"),
    download_enabled=False,
)


def preprocess(raw: bytes) -> np.ndarray:
    arr = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=422, detail="UNREADABLE_IMAGE")
    h, w = img.shape[:2]
    max_side = max(h, w)
    if max_side > 1800:
        scale = 1800.0 / max_side
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    enhanced = clahe.apply(gray)
    blurred = cv2.GaussianBlur(enhanced, (0, 0), 1.2)
    sharpened = cv2.addWeighted(enhanced, 1.4, blurred, -0.4, 0)
    return sharpened


def group_lines(detections: list[Any]) -> list[str]:
    items = []
    for box, text, conf in detections:
        cleaned = str(text).strip()
        if not cleaned or conf < 0.15:
            continue
        xs = [float(pt[0]) for pt in box]
        ys = [float(pt[1]) for pt in box]
        items.append(
            {
                "text": cleaned,
                "x_min": min(xs),
                "x_max": max(xs),
                "y_mid": (min(ys) + max(ys)) / 2.0,
                "height": max(ys) - min(ys),
            }
        )
    if not items:
        return []

    med_h = max(median(item["height"] for item in items), 12.0)
    items.sort(key=lambda item: item["y_mid"])

    rows: list[list[dict[str, Any]]] = []
    for item in items:
        if rows and abs(item["y_mid"] - rows[-1][0]["y_mid"]) <= med_h * 0.65:
            rows[-1].append(item)
        else:
            rows.append([item])

    lines: list[str] = []
    for row in rows:
        has_arabic = any(ARABIC_RE.search(item["text"]) for item in row)
        row.sort(key=lambda item: item["x_min"], reverse=has_arabic)
        lines.append(" ".join(item["text"] for item in row))
    return lines


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


@app.post("/ocr")
async def ocr(image: UploadFile = File(...)) -> dict[str, Any]:
    raw = await image.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="IMAGE_TOO_LARGE")
    processed = preprocess(raw)
    detections = reader.readtext(processed, detail=1, paragraph=False)
    lines = group_lines(detections)
    return {"lines": lines, "text": "\n".join(lines)}
