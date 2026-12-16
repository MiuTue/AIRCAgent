"""Tích hợp workflow với dữ liệu và ghi nhật ký trước khi trả kết quả."""

import json
from dataclasses import dataclass, field
from pathlib import Path
from threading import Lock
from time import monotonic_ns
from uuid import UUID

from ..sessions.log import DEFAULT_CATALOG, SessionLog
from ..sessions.report import build_session_report
from .graph import build_graph
from .state import Action, AgentState, Mode
from .tools.evidence import EvidenceIndex


@dataclass
class ActiveSession:
    log: SessionLog
    lock: Lock = field(default_factory=Lock)


class TourService:
    def __init__(self, log_dir: Path, model=None, catalog_path: Path = DEFAULT_CATALOG):
        self._log_dir = log_dir
        self._catalog_path = catalog_path
        self._catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
        self._exhibits = {item["id"]: item for item in self._catalog["exhibits"]}
        self._topics = {item["topic"].casefold(): item["topic"] for item in self._exhibits.values()}
        self._closed_at_start = [
            item["id"] for item in self._exhibits.values() if item["initial_status"] != "open"
        ]
        self._graph = build_graph(
            self._exhibits, self._catalog["rules"]["max_exhibits"], EvidenceIndex(), model
        )
        self._sessions: dict[str, ActiveSession] = {}
        self._lock = Lock()

    def scene(self) -> dict:
        return self._catalog

    def room_answer(self, exhibit_id: str, question: str) -> dict:
        if exhibit_id not in self._exhibits or not question.strip():
            raise ValueError("Điểm trưng bày hoặc câu hỏi không hợp lệ.")
        result = self._graph.invoke({
            "action": "ask", "exhibit_id": exhibit_id, "question": question,
            "closed": self._closed_at_start, "tools": [],
        })
        return result["answer"]

    def start(self, topic: str, budget_s: int, mode: Mode) -> dict:
        started_ns = monotonic_ns()
        canonical_topic = self._topics.get(topic.strip().casefold())
        if canonical_topic is None:
            raise ValueError("Chủ đề phải khớp dữ liệu AIRC.")
        if type(budget_s) is not int or budget_s < 0 or mode not in ("fixed", "adaptive"):
            raise ValueError("Quỹ thời gian hoặc chế độ tham quan không hợp lệ.")
        state: AgentState = {
            "action": "start", "topic": canonical_topic, "mode": mode, "remaining_s": budget_s,
            "closed": self._closed_at_start.copy(), "viewed": [], "tools": [], "route": [],
        }
        result = self._graph.invoke(state)
        log = SessionLog(
            self._log_dir, topic=canonical_topic, budget_s=budget_s, mode=mode,
            initial_route=result["route"], catalog_path=self._catalog_path, started_ns=started_ns,
        )
        report = log.snapshot()
        with self._lock:
            self._sessions[report["session_id"]] = ActiveSession(log)
        return self._response(report, result)

    def _get(self, session_id: str) -> ActiveSession:
        with self._lock:
            session = self._sessions.get(session_id)
        if session is None:
            raise KeyError(session_id)
        return session

    def turn(self, session_id: str, action: Action, exhibit_id=None, question=None) -> dict:
        session = self._get(session_id)
        with session.lock:
            log = session.log
            report = log.snapshot()
            if action == "end":
                self._finish(log, report)
                return self._response(log.snapshot(), {})
            if report["end_reason"]:
                raise ValueError("Phiên đã kết thúc.")
            if action not in ("open", "block", "ask") or exhibit_id not in self._exhibits:
                raise ValueError("Thao tác hoặc mã điểm không hợp lệ.")
            if action == "ask" and (not isinstance(question, str) or not question.strip()):
                raise ValueError("Vui lòng nhập câu hỏi.")

            closed = report["closed"]
            if action == "block":
                if exhibit_id in closed:
                    return self._response(report, {"explanation": f"{exhibit_id} đã đóng."})
                closed = [*closed, exhibit_id]
            state: AgentState = {
                "action": action, "session_id": session_id, "mode": report["mode"],
                "topic": report["topic"], "remaining_s": report["remaining_s"],
                "closed": closed, "viewed": report["viewed"], "route": report["remaining_route"],
                "exhibit_id": exhibit_id, "tools": [],
            }
            if action == "ask":
                state["question"] = question
            result = self._graph.invoke(state)
            if action == "open":
                point = self._exhibits[exhibit_id]
                result["card"] = {
                    key: point[key] for key in ("id", "name", "area", "topic", "duration_s", "room_id",
                                                "overview", "questions")
                }
                log.opened(exhibit_id)
            elif action == "block":
                log.block_and_plan(exhibit_id, result["route"])
            else:
                log.record_answer(exhibit_id, result["answer"])
            return self._response(log.snapshot(), result)

    @staticmethod
    def _finish(log, report):
        if report["remaining_route"]:
            reason = "visitor_ended"
        else:
            reasons = [
                change["reason"] for change in report["route_changes"]
                if change["reason"] != "status_changed"
            ]
            reason = "completed"
            if reasons and reasons[-1] in ("fixed_route_stopped", "no_eligible_point"):
                reason = reasons[-1]
            elif not report["initial_route"]:
                reason = "no_eligible_point"
        return log.end(reason)

    def report(self, session_id: str) -> dict:
        return build_session_report(self.journal(session_id))

    def journal(self, session_id: str) -> dict:
        try:
            session = self._get(session_id)
        except KeyError:
            try:
                canonical_id = str(UUID(session_id))
                return json.loads((self._log_dir / f"{canonical_id}.json").read_text(encoding="utf-8"))
            except (ValueError, FileNotFoundError) as error:
                raise KeyError(session_id) from error
        with session.lock:
            return json.loads(session.log.path.read_text(encoding="utf-8"))

    @staticmethod
    def _response(report: dict, result: dict) -> dict:
        ended = report["end_reason"] is not None
        return {
            **report,
            "next_exhibit_id": report["remaining_route"][0] if report["remaining_route"] and not ended else None,
            "tools": result.get("tools", []),
            "explanation": result.get("explanation") or report["end_explanation"],
            "planner": result.get("planner"),
            "answer": result.get("answer"),
            "card": result.get("card"),
            "highlight": (
                {"exhibit_id": None, "approach_floor_position": None}
                if ended else result.get("highlight")
            ),
        }
