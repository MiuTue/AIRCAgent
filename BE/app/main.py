"""API cho trang tham quan AIRC."""

import os
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .agent.models.local import configured_model
from .agent.service import TourService
from .agent.state import Mode


class StartTour(BaseModel):
    topic: str = Field(min_length=1, max_length=80)
    budget_s: int = Field(ge=0, strict=True)
    mode: Mode = "adaptive"


class OpenOrBlock(BaseModel):
    action: Literal["open", "block"]
    exhibit_id: str = Field(min_length=1, max_length=32)


class RoomQuestion(BaseModel):
    question: str = Field(min_length=1, max_length=500)


class Ask(RoomQuestion):
    action: Literal["ask"]
    exhibit_id: str = Field(min_length=1, max_length=32)


class EndTour(BaseModel):
    action: Literal["end"]


TourAction = Annotated[OpenOrBlock | Ask | EndTour, Field(discriminator="action")]


def create_app(service: TourService) -> FastAPI:
    app = FastAPI(title="AIRC Tour API")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5500", "http://127.0.0.1:5500"],
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

    @app.exception_handler(KeyError)
    async def unknown_session(_request: Request, _error: KeyError):
        return JSONResponse(status_code=404, content={"detail": "Không tìm thấy phiên."})

    @app.exception_handler(ValueError)
    async def invalid_action(_request: Request, error: ValueError):
        return JSONResponse(status_code=400, content={"detail": str(error)})

    @app.get("/api/scene")
    def scene():
        return service.scene()

    @app.post("/api/exhibits/{exhibit_id}/ask")
    def room_question(exhibit_id: str, payload: RoomQuestion):
        return service.room_answer(exhibit_id, payload.question)

    @app.post("/api/sessions", status_code=201)
    def start(payload: StartTour):
        return service.start(payload.topic, payload.budget_s, payload.mode)

    @app.post("/api/sessions/{session_id}/actions")
    def action(session_id: UUID, payload: TourAction):
        return service.turn(str(session_id), **payload.model_dump())

    @app.get("/api/sessions/{session_id}/report")
    def report(session_id: UUID):
        return service.report(str(session_id))

    @app.get("/api/sessions/{session_id}/log")
    def journal(session_id: UUID):
        return JSONResponse(
            service.journal(str(session_id)),
            headers={"Content-Disposition": f'attachment; filename="{session_id}.json"'},
        )

    return app


def app_factory() -> FastAPI:
    log_dir = Path(os.getenv("AIRC_LOG_DIR", str(Path(__file__).resolve().parents[1] / "runtime" / "sessions")))
    return create_app(TourService(log_dir, model=configured_model()))
