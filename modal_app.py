
import modal
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.responses import FileResponse
from pathlib import Path
import subprocess
import tempfile

app = modal.App("alaa-max-video-api")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg")
    .pip_install("fastapi", "python-multipart")
)

web = FastAPI(title="Alaa Max Studio")

@web.get("/health")
def health():
    return {
        "status": "ok",
        "message": "Alaa Max Studio is running"
    }

@web.post("/process")
async def process_video(
    video: UploadFile = File(...),
    resolution: str = Form("1080"),
    fps: str = Form("30"),
    crf: int = Form(20)
):
    if resolution not in ["720", "1080", "2160"]:
        raise HTTPException(400, "Invalid resolution")

    if fps not in ["30", "60"]:
        raise HTTPException(400, "Invalid FPS")

    if not 16 <= crf <= 30:
        raise HTTPException(400, "Invalid quality")

    workdir = Path(tempfile.mkdtemp())
    source = workdir / "input.mp4"
    output = workdir / "alaa-max-enhanced.mp4"

    data = await video.read()

    if not data:
        raise HTTPException(400, "Empty video")

    if len(data) > 500 * 1024 * 1024:
        raise HTTPException(413, "Maximum file size is 500 MB")

    source.write_bytes(data)

    if resolution == "720":
        scale = "scale=-2:720"
    elif resolution == "1080":
        scale = "scale=-2:1080"
    else:
        scale = (
            "scale=3840:2160:force_original_aspect_ratio=decrease,"
            "pad=3840:2160:(ow-iw)/2:(oh-ih)/2"
        )

    command = [
        "ffmpeg",
        "-y",
        "-i", str(source),
        "-vf", f"{scale},fps={fps}",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", str(crf),
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "192k",
        "-movflags", "+faststart",
        str(output)
    ]

    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=1800
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "Processing timeout")

    if result.returncode != 0 or not output.exists():
        raise HTTPException(500, "FFmpeg processing failed")

    return FileResponse(
        output,
        media_type="video/mp4",
        filename="alaa-max-enhanced.mp4"
    )

@app.function(
    image=image,
    timeout=2100,
    memory=4096,
    max_containers=1
)
@modal.asgi_app()
def api():
    return web

