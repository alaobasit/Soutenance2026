from fastapi import FastAPI, UploadFile, File, Form
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
import tempfile
import os
import time
import uuid
from pathlib import Path
import json

# Google Cloud Speech (optional - will use mock if GOOGLE_APPLICATION_CREDENTIALS not set)
try:
    from google.cloud import speech_v1 as speech
    HAS_GOOGLE_SPEECH = True
except ImportError:
    HAS_GOOGLE_SPEECH = False

app = FastAPI()

static_dir = os.path.join(os.path.dirname(__file__), "static")
uploads_dir = os.path.join(static_dir, "uploads")
os.makedirs(uploads_dir, exist_ok=True)
if not os.path.exists(static_dir):
    os.makedirs(static_dir, exist_ok=True)

app.mount("/static", StaticFiles(directory=static_dir), name="static")


@app.get("/", response_class=HTMLResponse)
def index():
    index_path = os.path.join(static_dir, "index.html")
    with open(index_path, "r", encoding="utf-8") as f:
        return HTMLResponse(f.read())


@app.get("/health")
def health():
    return {"status": "ok", "mode": "google_stt" if HAS_GOOGLE_SPEECH else "mock"}


@app.post("/upload")
async def upload(file: UploadFile = File(...), target_text: str = Form(...)):
    # Read uploaded audio bytes
    audio_bytes = await file.read()

    # Save upload for playback and inspection
    ext = Path(file.filename).suffix or ".webm"
    fname = f"rec_{int(time.time())}_{uuid.uuid4().hex[:8]}{ext}"
    out_path = os.path.join(uploads_dir, fname)
    with open(out_path, "wb") as f:
        f.write(audio_bytes)

    playback_url = f"/static/uploads/{fname}"

    # Use real Google Speech-to-Text if available, else mock
    if HAS_GOOGLE_SPEECH and os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
        return process_with_google_stt(audio_bytes, target_text, playback_url, file)
    else:
        return process_with_mock_stt(target_text, playback_url)


def process_with_google_stt(audio_bytes, target_text, playback_url, file):
    """Process with actual Google Cloud Speech-to-Text."""
    client = speech.SpeechClient()
    audio = speech.RecognitionAudio(content=audio_bytes)
    
    # Try to set encoding based on file extension or content-type
    encoding = speech.RecognitionConfig.AudioEncoding.ENCODING_UNSPECIFIED
    sample_rate = 48000
    lower_name = file.filename.lower()
    if lower_name.endswith('.webm') or 'webm' in (file.content_type or ''):
        try:
            encoding = speech.RecognitionConfig.AudioEncoding.WEBM_OPUS
        except Exception:
            encoding = speech.RecognitionConfig.AudioEncoding.ENCODING_UNSPECIFIED
        sample_rate = 48000
    elif lower_name.endswith('.wav'):
        encoding = speech.RecognitionConfig.AudioEncoding.LINEAR16
        sample_rate = 16000

    config = speech.RecognitionConfig(
        encoding=encoding,
        sample_rate_hertz=sample_rate,
        language_code="en-US",
        enable_word_time_offsets=True,
        enable_automatic_punctuation=True,
    )

    try:
        response = client.recognize(config=config, audio=audio)
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=500)

    # Aggregate transcript and word-level info
    transcript = "".join([r.alternatives[0].transcript for r in response.results])
    words = []
    for r in response.results:
        alt = r.alternatives[0]
        for w in alt.words:
            start = w.start_time
            end = w.end_time
            words.append({
                "word": w.word,
                "start_time": float(start.seconds) + start.nanos * 1e-9,
                "end_time": float(end.seconds) + end.nanos * 1e-9,
                "confidence": alt.confidence,
            })

    # Basic heuristic: compare expected words to recognized words by position
    def normalize(s):
        return "".join(ch for ch in s.lower() if ch.isalnum() or ch.isspace()).split()

    expected = normalize(target_text)
    recognized = [w["word"].lower() for w in words]

    errors = []
    for i, exp in enumerate(expected):
        rec = recognized[i] if i < len(recognized) else ""
        if rec != exp:
            errors.append({"position": i, "expected": exp, "recognized": rec})

    return {
        "transcript": transcript,
        "words": words,
        "errors": errors,
        "target_text": target_text,
        "playback_url": playback_url,
    }


def process_with_mock_stt(target_text, playback_url):
    """Mock pronunciation scoring for testing (no Google Cloud credentials needed)."""
    def normalize(s):
        return "".join(ch for ch in s.lower() if ch.isalnum() or ch.isspace()).split()

    words_in_target = normalize(target_text)
    
    # Simulate recognized words with slight variations and timestamps
    words = []
    current_time = 0.1
    for i, word in enumerate(words_in_target):
        duration = len(word) * 0.1 + 0.2
        words.append({
            "word": word,
            "start_time": current_time,
            "end_time": current_time + duration,
            "confidence": 0.85 + (i % 3) * 0.05,
        })
        current_time += duration + 0.15

    # Simulate some errors (intentionally mismatch some words)
    errors = []
    if len(words_in_target) > 0:
        # Simulate a pronunciation error in the first or second word
        idx = 0 if len(words_in_target) > 1 else 0
        if idx < len(words):
            errors.append({
                "position": idx,
                "expected": words_in_target[idx],
                "recognized": words_in_target[idx][0] + "*" + words_in_target[idx][1:],  # Mock typo
            })

    transcript = " ".join(words_in_target)

    return {
        "transcript": transcript,
        "words": words,
        "errors": errors,
        "target_text": target_text,
        "playback_url": playback_url,
        "note": "Mock mode (Google Cloud credentials not configured). Set GOOGLE_APPLICATION_CREDENTIALS env var and install google-cloud-speech for real pronunciation scoring.",
    }
