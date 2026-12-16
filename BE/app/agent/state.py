"""Trạng thái của một lượt xử lý trong chuyến tham quan."""

from typing import Literal, TypedDict

Action = Literal["start", "open", "block", "ask", "end"]
Mode = Literal["fixed", "adaptive"]


class AgentState(TypedDict, total=False):
    action: Action
    session_id: str
    mode: Mode
    topic: str
    viewed: list[str]
    closed: list[str]
    route: list[str]
    remaining_s: int
    exhibit_id: str
    question: str
    tools: list[dict]
    candidates: list[dict]
    planner: str
    explanation: str
    answer: dict
    highlight: dict
