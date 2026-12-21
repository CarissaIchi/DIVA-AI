from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote
import logging
import os
import random
import threading
import time

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from AI_model import predictor as DyslexiaModel
from reader import scanny

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s",
)
logger = logging.getLogger("diva-web")

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = Path(os.getenv("MODEL_PATH", str(BASE_DIR / "DIVAmodel5.pt")))
AUDIO_DIR = BASE_DIR / "audio"
STATIC_DIR = BASE_DIR / "static"

SUPPORTED_AUDIO_EXTS = {".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac", ".webm"}
MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MB

inference_semaphore = threading.BoundedSemaphore(value=4)
state: dict = {}


def get_audio_files() -> list[Path]:
    if not AUDIO_DIR.exists():
        return []
    return sorted(
        p for p in AUDIO_DIR.iterdir()
        if p.is_file() and p.suffix.lower() in SUPPORTED_AUDIO_EXTS
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Loading AI model from %s ...", MODEL_PATH)
    state["model"] = DyslexiaModel(model_path=MODEL_PATH)
    logger.info(
        "Model loaded | arch=%s | ensemble=%d | img_size=%d | device=%s",
        state["model"].arch,
        len(state["model"].models),
        state["model"].img_size,
        state["model"].device,
    )
    yield
    state.clear()


app = FastAPI(title="DiVA Dyslexia Screening Web", version="1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    model = state.get("model")
    if model is None:
        raise HTTPException(status_code=503, detail="Model belum siap.")
    return {
        "status": "ok",
        "arch": model.arch,
        "num_models": len(model.models),
        "img_size": model.img_size,
        "class_names": model.class_names,
        "audio_count": len(get_audio_files()),
    }


@app.get("/api/audio/random")
def random_audio(exclude: str = Query(default="")):
    audio_files = get_audio_files()
    if not audio_files:
        raise HTTPException(
            status_code=404,
            detail="Folder audio kosong atau tidak ditemukan.",
        )

    candidates = [f for f in audio_files if f.name != exclude]
    chosen = random.choice(candidates if candidates else audio_files)

    return {
        "filename": chosen.name,
        "url": f"/audio/{quote(chosen.name)}",
    }


@app.post("/api/predict")
def predict(file: UploadFile = File(...)):
    model = state.get("model")
    if model is None:
        raise HTTPException(status_code=503, detail="Model AI belum dimuat.")

    img_bytes = file.file.read()
    if not img_bytes:
        raise HTTPException(status_code=400, detail="File gambar kosong.")
    if len(img_bytes) > MAX_FILE_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Ukuran gambar terlalu besar (maksimal 5 MB).",
        )

    acquired = inference_semaphore.acquire(blocking=True, timeout=30)
    if not acquired:
        raise HTTPException(
            status_code=503,
            detail="Server sedang sibuk, silakan coba beberapa saat lagi.",
        )

    t0 = time.perf_counter()
    try:
        letters = scanny(img_bytes, img_size=model.img_size)
        result = model.predict(letters)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        result["processing_ms"] = elapsed_ms
        logger.info(
            "POST /api/predict | letters=%d | category=%s | risk=%.1f%% | %.1fms",
            result["letter_count"],
            result["risk"]["category"],
            result["risk"]["score_risk_percentage"],
            elapsed_ms,
        )
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e) or "Foto tidak valid.")
    finally:
        inference_semaphore.release()


if AUDIO_DIR.exists():
    app.mount("/audio", StaticFiles(directory=AUDIO_DIR), name="audio")

if STATIC_DIR.exists():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")