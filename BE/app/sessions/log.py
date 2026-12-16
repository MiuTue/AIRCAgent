"""Ghi sự kiện nghiệp vụ thành một tệp JSON cho mỗi phiên."""

import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from time import monotonic_ns
from typing import Literal
from uuid import uuid4

from ..agent.tools.evidence import EvidenceIndex
from .report import EndReason, PlanReason, build_session_report

DEFAULT_CATALOG = Path(__file__).resolve().parents[2] / "data" / "airc.json"


class SessionLog:
    def __init__(
        self,
        directory: Path,
        *,
        topic: str,
        budget_s: int,
        mode: Literal["fixed", "adaptive"],
        initial_route: list[str],
        catalog_path: Path = DEFAULT_CATALOG,
        started_ns: int | None = None,
    ):
        catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
        self._exhibits = {item["id"]: item for item in catalog["exhibits"]}
        self._limit = catalog["rules"]["max_exhibits"]
        self._closed = {
            item["id"] for item in catalog["exhibits"] if item["initial_status"] != "open"
        }
        if topic not in {item["topic"] for item in self._exhibits.values()}:
            raise ValueError("Unknown catalog topic")
        if type(budget_s) is not int or budget_s < 0:
            raise ValueError("Budget must be a nonnegative integer")
        if mode not in ("fixed", "adaptive"):
            raise ValueError("Unknown tour mode")

        self._validate_route(initial_route, topic, [], self._closed, budget_s)
        self._lock = Lock()
        self._started_ns = monotonic_ns() if started_ns is None else started_ns
        self._session_id = str(uuid4())
        self._events = []
        self.path = directory / f"{self._session_id}.json"
        self._append(
            {"type": "start", "topic": topic, "budget_s": budget_s, "mode": mode},
            self._plan(initial_route, "initial"),
        )

    def _validate_route(self, route, topic, viewed, closed, remaining):
        if len(route) != len(set(route)) or len(route) + len(viewed) > self._limit:
            raise ValueError("Route exceeds the visit limit or repeats a point")
        time_needed = 0
        for exhibit_id in route:
            exhibit = self._exhibits[exhibit_id]
            if exhibit_id in closed or exhibit_id in viewed or exhibit["topic"] != topic:
                raise ValueError(f"Ineligible route point: {exhibit_id}")
            time_needed += exhibit["duration_s"]
        if time_needed > remaining:
            raise ValueError("Route exceeds remaining time")

    @staticmethod
    def _plan(route: list[str], reason: PlanReason, blocked_exhibit_id: str | None = None):
        return {
            "type": "plan",
            "route": list(route),
            "reason": reason,
            "blocked_exhibit_id": blocked_exhibit_id,
        }

    def _append(self, *events: dict) -> None:
        if self._events and self._events[-1]["type"] == "end":
            raise ValueError("Session has ended")
        elapsed_ms = max(0, (monotonic_ns() - self._started_ns) // 1_000_000)
        pending = self._events + [
            {"seq": seq, "t_ms": 0 if event["type"] == "start" else elapsed_ms, **event}
            for seq, event in enumerate(events, start=len(self._events) + 1)
        ]
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = None
        try:
            with NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=self.path.parent, suffix=".tmp", delete=False
            ) as temp:
                temp_path = Path(temp.name)
                json.dump(
                    {"session_id": self._session_id, "events": pending},
                    temp,
                    ensure_ascii=False,
                    indent=2,
                )
                temp.write("\n")
            temp_path.replace(self.path)
            self._events = pending
        finally:
            if temp_path is not None:
                temp_path.unlink(missing_ok=True)

    def _report(self) -> dict:
        return build_session_report({"session_id": self._session_id, "events": self._events})

    def report(self) -> dict:
        with self._lock:
            return self._report()

    def opened(self, exhibit_id: str) -> bool:
        """Gọi sau khi chuẩn bị thẻ thành công, trước khi trả response."""
        with self._lock:
            report = self._report()
            if exhibit_id in report["viewed"]:
                return False
            self._validate_route(
                [exhibit_id], report["topic"], report["viewed"], self._closed, report["remaining_s"]
            )
            self._append({
                "type": "open",
                "exhibit_id": exhibit_id,
                "duration_s": self._exhibits[exhibit_id]["duration_s"],
            })
            return True

    def block_and_plan(self, exhibit_id: str, remaining_route: list[str]) -> bool:
        """Ghi thay đổi trạng thái và tuyến tương ứng trong cùng lần lưu."""
        with self._lock:
            if exhibit_id not in self._exhibits:
                raise ValueError("Unknown exhibit")
            if exhibit_id in self._closed:
                return False
            report = self._report()
            closed = self._closed | {exhibit_id}
            previous_route = report["remaining_route"]
            if self._events[0]["mode"] == "fixed":
                cutoff = previous_route.index(exhibit_id) if exhibit_id in previous_route else len(previous_route)
                if remaining_route != previous_route[:cutoff]:
                    raise ValueError("A fixed tour must retain the unblocked prefix of its route")
                reason = "fixed_route_stopped" if cutoff < len(previous_route) else "status_changed"
            elif remaining_route == previous_route:
                reason = "status_changed"
            else:
                reason = "point_closed" if remaining_route else "no_eligible_point"
            self._validate_route(
                remaining_route, report["topic"], report["viewed"], closed, report["remaining_s"]
            )
            self._append(
                {"type": "blocked", "exhibit_id": exhibit_id},
                self._plan(remaining_route, reason, exhibit_id),
            )
            self._closed = closed
            return True

    def answer(self, exhibit_id: str, question: str, evidence: EvidenceIndex) -> dict:
        """Trả kết quả tra cứu sau khi lưu dấu vết đã lọc."""
        return self.record_answer(exhibit_id, evidence.lookup(exhibit_id, question))

    def record_answer(self, exhibit_id: str, result: dict) -> dict:
        """Ghi kết quả nhận trực tiếp từ công cụ tra cứu của backend."""
        with self._lock:
            if exhibit_id not in self._exhibits or exhibit_id in self._closed:
                raise ValueError("Exhibit is unavailable for questions")
            self._append({
                "type": "answer",
                "exhibit_id": exhibit_id,
                "source_id": result["source_id"],
                "trace": result["trace"],
            })
            return result

    def snapshot(self) -> dict:
        with self._lock:
            return {
                **self._report(),
                "mode": self._events[0]["mode"],
                "closed": sorted(self._closed),
            }

    def end(self, reason: EndReason) -> dict:
        if reason not in ("completed", "no_eligible_point", "fixed_route_stopped", "visitor_ended"):
            raise ValueError("Unknown end reason")
        with self._lock:
            if self._events[-1]["type"] != "end":
                self._append({"type": "end", "reason": reason})
            return self._report()
