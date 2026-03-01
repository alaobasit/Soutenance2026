# lingua — Pronunciation Trainer (Prototype)

Minimal prototype for the "lingua" project: web-based audio capture, upload to a FastAPI backend, and Google Cloud Speech-to-Text transcription with simple pronunciation heuristics.

Prerequisites
- Python 3.10+
- Google Cloud account and Speech-to-Text enabled
- Service account JSON key with appropriate permissions. Set `GOOGLE_APPLICATION_CREDENTIALS` to its path.

Quick start

1. Set Google credentials (PowerShell example):

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS="C:\path\to\service-account.json"
```

2. Install backend dependencies and run:

```powershell
python -m pip install -r backend/requirements.txt
cd backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

3. Open the prototype in your browser:

http://localhost:8000/

What this prototype does
- Records audio in the browser and uploads it to `/upload` with an expected target phrase.
- Backend sends the audio to Google Speech-to-Text and returns the transcript, word timestamps, and a basic heuristic comparing the recognized words to the target phrase (possible pronunciation issues flagged).

Notes & next steps
- Replace the heuristic with phoneme alignment or a neural pronunciation scorer for production-grade scoring.
- Add authentication, secure storage, and deployment instructions when moving to production.
