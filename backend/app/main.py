import asyncio
import shutil

from pathlib import Path
from sse_starlette.sse import EventSourceResponse
from app.job_manager import create_job, get_job, start_batch_job, stream_job_events

from fastapi import Body
from fastapi.responses import Response
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from app.config import USER_TEMPLATES_DIR, save_json
from app.pdf_service import generate_pdf_bytes
from app.pdf_service import resolve_template_path

from contextlib import asynccontextmanager

from app.config import init_workspace_storage, load_json
from app.excel_service import parse_and_filter_excel
from app.logger import LOG_FILE, log_event, setup_logger

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_workspace_storage()
    setup_logger()
    log_event("APP_STARTED", "Certificate Management Tool backend initialized")
    yield

app = FastAPI(title="Certificate Management Tool", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/api/health")
def health_check():
    return {"status": "ok"}

@app.get("/api/profiles")
def get_profiles():
    return load_json("profiles.json")

@app.get("/api/settings")
def get_settings():
    return load_json("settings.json")

@app.post("/api/excel/upload")
async def upload_excel(profile_id: str = Form(...), file: UploadFile = File(...)):
    profiles_data = load_json("profiles.json")
    profile = next((p for p in profiles_data["profiles"] if p["id"] == profile_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail=f"Profile '{profile_id}' not found.")

    log_event("PROFILE_SELECTED", f"profile={profile_id}")
    file_bytes = await file.read()

    try:
        result = parse_and_filter_excel(file_bytes, file.filename or "upload.xlsx", profile)
        return result
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))

@app.get("/api/logs/download")
def download_logs():
    if not LOG_FILE.exists():
        raise HTTPException(status_code=404, detail="No log file found yet.")
    return FileResponse(LOG_FILE, media_type="text/plain", filename="diagnostic_log.txt")

@app.put("/api/settings")
def update_settings(payload: dict = Body(...)):
    save_json("settings.json", payload)
    log_event("SETTINGS_UPDATED", f"active_preset={payload.get('active_preset_id')}")
    return payload

@app.post("/api/profiles/{profile_id}/template")
async def upload_profile_template(profile_id: str, file: UploadFile = File(...)):
    data = load_json("profiles.json")
    profile = next((p for p in data["profiles"] if p["id"] == profile_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")

    ext = (file.filename or "template.png").split(".")[-1].lower()
    if ext not in ("png", "jpg", "jpeg"):
        raise HTTPException(status_code=400, detail="Only PNG or JPG images are supported.")

    saved_name = f"{profile_id}_custom.{ext}"
    with open(USER_TEMPLATES_DIR / saved_name, "wb") as f:
        shutil.copyfileobj(file.file, f)

    profile.setdefault("overrides", {})["template_image"] = saved_name
    save_json("profiles.json", data)
    log_event("TEMPLATE_UPDATED", f"profile={profile_id} file={saved_name}")
    return {"profile_id": profile_id, "template_image": saved_name}

@app.put("/api/profiles/{profile_id}/orientation")
def update_profile_orientation(profile_id: str, payload: dict = Body(...)):
    orientation = payload.get("orientation")
    if orientation not in ("portrait", "landscape"):
        raise HTTPException(status_code=400, detail="Orientation must be 'portrait' or 'landscape'.")

    data = load_json("profiles.json")
    profile = next((p for p in data["profiles"] if p["id"] == profile_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")

    profile.setdefault("overrides", {})["orientation"] = orientation
    save_json("profiles.json", data)
    log_event("ORIENTATION_UPDATED", f"profile={profile_id} orientation={orientation}")
    return {"profile_id": profile_id, "orientation": orientation}

@app.post("/api/profiles/{profile_id}/reset")
def reset_profile_overrides(profile_id: str):
    data = load_json("profiles.json")
    profile = next((p for p in data["profiles"] if p["id"] == profile_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")

    profile["overrides"] = {"template_image": None, "orientation": None}
    save_json("profiles.json", data)
    log_event("PROFILE_RESET", f"profile={profile_id}")
    return {"profile_id": profile_id, "status": "reset_to_default"}

@app.post("/api/preview")
def generate_live_preview(payload: dict = Body(...)):
    profile_id = payload.get("profile_id")
    row = payload.get("row")
    if not profile_id or not row:
        raise HTTPException(status_code=400, detail="Both 'profile_id' and 'row' are required.")

    profiles_data = load_json("profiles.json")
    profile = next((p for p in profiles_data["profiles"] if p["id"] == profile_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")

    settings_data = load_json("settings.json")
    active_id = settings_data.get("active_preset_id")
    preset = next((p for p in settings_data["presets"] if p["id"] == active_id), settings_data["presets"])

    pdf_bytes = generate_pdf_bytes([row], profile, preset, include_background=True)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": "inline; filename=live_preview.pdf"},
    )

@app.post("/api/jobs/generate")
async def submit_batch_job(payload: dict = Body(...)):
    profile_id = payload.get("profile_id")
    rows = payload.get("rows", [])

    # Keep only checked rows if _selected is present
    checked_rows = [r for r in rows if r.get("_selected", True)]
    if not profile_id or not checked_rows:
        raise HTTPException(status_code=400, detail="A valid profile_id and at least one selected row are required.")

    profiles_data = load_json("profiles.json")
    profile = next((p for p in profiles_data["profiles"] if p["id"] == profile_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")

    settings_data = load_json("settings.json")
    active_id = settings_data.get("active_preset_id")
    preset = next((p for p in settings_data["presets"] if p["id"] == active_id), settings_data["presets"])

    log_event("DATA_SUBMITTED", f"profile={profile_id} selected_rows={len(checked_rows)}")
    job_id = create_job()
    asyncio.create_task(start_batch_job(job_id, checked_rows, profile, preset))
    return {"job_id": job_id}

@app.get("/api/jobs/{job_id}/events")
async def job_events(job_id: str):
    if not get_job(job_id):
        raise HTTPException(status_code=404, detail="Job not found.")
    return EventSourceResponse(stream_job_events(job_id))

@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return {
        "job_id": job["job_id"],
        "status": job["status"],
        "percentage": job["percentage"],
        "stage": job["stage"],
        "message": job["message"],
        "error": job["error"],
    }

@app.get("/api/jobs/{job_id}/download")
def download_job_zip(job_id: str):
    job = get_job(job_id)
    if not job or job["status"] != "completed" or not job["zip_path"]:
        raise HTTPException(status_code=404, detail="Completed batch archive not found.")
    zip_file = Path(job["zip_path"])
    return FileResponse(zip_file, media_type="application/zip", filename=zip_file.name)

@app.get("/api/profiles/{profile_id}/template-image")
def get_profile_template_image(profile_id: str):
    data = load_json("profiles.json")
    profile = next((p for p in data["profiles"] if p["id"] == profile_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")
    img_path = resolve_template_path(profile)
    if not img_path:
        raise HTTPException(status_code=404, detail="No template image configured.")
    return FileResponse(img_path)