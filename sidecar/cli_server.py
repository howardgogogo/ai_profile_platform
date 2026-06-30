"""
Hermes CLI Sidecar Server

A tiny HTTP wrapper around the `hermes` CLI. Runs inside a container that
shares the agent image (so the `hermes` binary is available) and mounts the
same HERMES_HOME data volume as the agent container.

The web-ui (ai_employee_frontend) calls POST /cli instead of execFile('hermes')
locally, so the web-ui image does not need to ship the hermes CLI.

Usage:
    python3 cli_server.py
    # override via env:
    #   PORT            listen port (default 9100)
    #   HERMES_BIN      hermes binary path (default 'hermes')
    #   HERMES_HOME     default HERMES_HOME if request omits env
    #   CLI_TOKEN       shared secret; if set, requests must send Authorization: Bearer <token>
"""

import os
import subprocess
from typing import Optional

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
import uvicorn

HERMES_BIN = os.environ.get("HERMES_BIN", "hermes").strip()
DEFAULT_HERMES_HOME = os.environ.get("HERMES_HOME", "")
CLI_TOKEN = os.environ.get("CLI_TOKEN", "").strip()
PORT = int(os.environ.get("PORT", "9100"))

# Cap how long a single CLI invocation may run. Hermes profile/sessions/cron
# commands are quick; gateway start/stop can take a few seconds. The web-ui
# also passes its own per-call timeout — we use the smaller of the two.
MAX_TIMEOUT = 120

app = FastAPI(title="Hermes CLI Sidecar")


def _check_token(authorization: Optional[str]) -> None:
    if not CLI_TOKEN:
        return
    if not authorization:
        raise HTTPException(status_code=401, detail="missing Authorization header")
    parts = authorization.split(" ", 1)
    token = parts[1] if len(parts) == 2 and parts[0].lower() == "bearer" else authorization
    if token.strip() != CLI_TOKEN:
        raise HTTPException(status_code=403, detail="invalid token")


@app.get("/health")
async def health() -> dict:
    return {"ok": True, "hermes": HERMES_BIN}


@app.post("/cli")
async def run_cli(request: Request, authorization: Optional[str] = Header(default=None)) -> JSONResponse:
    _check_token(authorization)

    body = await request.json()
    args = body.get("args")
    if not isinstance(args, list) or not args:
        raise HTTPException(status_code=400, detail="args must be a non-empty list")

    # Validate every arg is a string — we pass the list directly to subprocess
    # (never shell-escape), so non-string values would corrupt the call.
    if not all(isinstance(a, str) for a in args):
        raise HTTPException(status_code=400, detail="all args must be strings")

    # Caller-supplied env overlays HERMES_HOME etc. onto the server's env.
    extra_env = body.get("env") or {}
    if not isinstance(extra_env, dict) or not all(
        isinstance(k, str) and isinstance(v, str) for k, v in extra_env.items()
    ):
        raise HTTPException(status_code=400, detail="env must be a dict of str->str")

    env = os.environ.copy()
    if DEFAULT_HERMES_HOME and "HERMES_HOME" not in extra_env:
        env["HERMES_HOME"] = DEFAULT_HERMES_HOME
    env.update(extra_env)

    timeout = body.get("timeout")
    if timeout is None:
        timeout = MAX_TIMEOUT
    else:
        try:
            timeout = min(int(timeout), MAX_TIMEOUT)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="timeout must be an int")
    if timeout <= 0:
        timeout = MAX_TIMEOUT

    max_buffer = int(body.get("maxBuffer", 64 * 1024 * 1024))
    # subprocess.run text mode buffers full output; ignore maxBuffer for now —
    # hermes CLI output is small. Kept in the API for forward compatibility.

    try:
        proc = subprocess.run(
            [HERMES_BIN, *args],
            capture_output=True,
            text=True,
            env=env,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail=f"hermes timed out after {timeout}s")
    except FileNotFoundError:
        raise HTTPException(status_code=500, detail=f"hermes binary not found: {HERMES_BIN}")

    # Always return 200 with exitCode in the body — the caller decides whether
    # a non-zero exit is an error. This mirrors execFile's stdout/stderr shape.
    return JSONResponse(
        {
            "stdout": proc.stdout,
            "stderr": proc.stderr,
            "exitCode": proc.returncode,
            "args": args,
        }
    )


if __name__ == "__main__":
    print(
        f"hermes-cli-sidecar starting on :{PORT} (hermes={HERMES_BIN}, "
        f"HERMES_HOME={DEFAULT_HERMES_HOME or '<unset>'}, "
        f"auth={'on' if CLI_TOKEN else 'off'})",
        flush=True,
    )
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="warning")
