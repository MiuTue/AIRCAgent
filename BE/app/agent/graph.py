"""Workflow LangGraph bao quanh vòng gọi công cụ ReAct của LangChain."""

import json
import logging

from langchain.agents import create_agent
from langchain_core.messages import ToolMessage
from langgraph.graph import END, START, StateGraph

from .rules.planner import plan_with_reasons
from .state import AgentState
from .tools.tour import make_evidence_tool, make_highlight_tool, make_status_tool

logger = logging.getLogger(__name__)


def build_graph(exhibits: dict[str, dict], visit_limit: int, evidence, model=None):
    highlight_tool = make_highlight_tool(exhibits)

    def status_tool(state):
        return make_status_tool(exhibits, state["closed"], state["viewed"], state["topic"])

    def read_status(state: AgentState) -> dict:
        tool = status_tool(state)
        candidates = tool.invoke({})
        trace = {
            "tool": tool.name,
            "input": {"topic": state["topic"], "viewed": state["viewed"]},
            "result": candidates,
        }
        return {"candidates": candidates, "tools": [*state["tools"], trace]}

    def react_plan(state, slots, expected):
        tool = status_tool(state)
        try:
            agent = create_agent(
                model,
                tools=[tool],
                system_prompt=(
                    "Bạn lập tuyến AIRC. Phải gọi get_exhibit_status trước. Xét độ ưu tiên "
                    "tăng dần. Bỏ qua điểm đóng hoặc vượt quỹ còn lại, rồi xét điểm sau. "
                    "Trừ thời lượng mỗi điểm đã chọn khỏi quỹ dự kiến. Dừng ở số chỗ tối đa. "
                    'Chỉ trả một đối tượng JSON dạng {"route":["ID"]}, không dùng markdown.'
                ),
            )
            output = agent.invoke(
                {"messages": [{
                    "role": "user",
                    "content": f'Quỹ còn {state["remaining_s"]} giây, còn tối đa {slots} điểm.',
                }]},
                config={"recursion_limit": 5},
            )
            messages = output["messages"]
            if not any(isinstance(msg, ToolMessage) and msg.name == tool.name for msg in messages):
                return "rules_fallback"
            proposed = json.loads(messages[-1].text)
            if isinstance(proposed, dict) and proposed.get("route") == expected:
                return "react_verified"
        except Exception as error:
            logger.info("Local route planner unavailable: %s", type(error).__name__)
        return "rules_fallback"

    def plan(state: AgentState) -> dict:
        blocked_id = state.get("exhibit_id")
        if state["action"] == "block" and state["mode"] == "fixed":
            current = state["route"]
            if blocked_id in current:
                prefix = current[:current.index(blocked_id)]
                message = f"{blocked_id} tạm đóng. Chế độ giữ tuyến sẽ dừng trước điểm này."
                return {"route": prefix, "planner": "fixed", "explanation": message}
            return {
                "planner": "fixed",
                "explanation": f"{blocked_id} tạm đóng. Các điểm trong tuyến còn lại vẫn mở.",
            }

        slots = visit_limit - len(state["viewed"])
        route, reasons = plan_with_reasons(state["candidates"], state["remaining_s"], slots)
        planner = "rules"
        if model is not None and state["mode"] == "adaptive" and slots > 0:
            planner = react_plan(state, slots, route)
        message = f'Xét các điểm {state["topic"]} chưa xem theo thứ tự ưu tiên. {reasons}'
        if blocked_id and not any(p["id"] == blocked_id for p in state["candidates"]):
            message = f"{blocked_id} tạm đóng. {message}"
        if slots <= 0:
            message = "Đã đủ số điểm tham quan của chuyến."
        elif not route:
            message += " Không còn điểm phù hợp."
        elif blocked_id and route == state["route"]:
            message += " Giữ nguyên tuyến còn lại."
        elif blocked_id:
            message += f" Tiếp theo là {route[0]}."
        return {"route": route, "planner": planner, "explanation": message}

    def advance(state: AgentState) -> dict:
        exhibit_id = state["exhibit_id"]
        if exhibit_id in state["viewed"]:
            return {"explanation": f"Thẻ {exhibit_id} đã xem. Quỹ thời gian giữ nguyên."}
        route = state["route"]
        available = {item["id"] for item in state["candidates"] if item["status"] == "open"}
        if not route or exhibit_id != route[0] or exhibit_id not in available:
            raise ValueError("Điểm này hiện chưa phải điểm dừng tiếp theo còn mở trong tuyến.")
        upcoming = route[1:]
        message = f"Đã mở thẻ {exhibit_id}."
        if upcoming:
            message += f" Điểm tiếp theo là {upcoming[0]}."
        else:
            message += " Tuyến còn lại đã hết."
        return {"route": upcoming, "explanation": message}

    def highlight(state: AgentState) -> dict:
        exhibit_id = state["route"][0] if state["route"] else None
        args = {"exhibit_id": exhibit_id}
        result = highlight_tool.invoke(args)
        return {
            "highlight": result,
            "tools": [*state["tools"], {"tool": highlight_tool.name, "input": args, "result": result}],
        }

    def answer(state: AgentState) -> dict:
        if state["exhibit_id"] in state["closed"]:
            raise ValueError("Điểm trưng bày này đang đóng.")
        tool = make_evidence_tool(evidence, state["exhibit_id"], state["question"])
        result = tool.invoke({})
        return {"answer": result, "tools": [*state["tools"], result["trace"]]}

    builder = StateGraph(AgentState)
    builder.add_node("read_status", read_status)
    builder.add_node("plan", plan)
    builder.add_node("advance", advance)
    builder.add_node("highlight", highlight)
    builder.add_node("answer", answer)
    builder.add_conditional_edges(
        START,
        lambda state: state["action"],
        {"start": "read_status", "block": "read_status", "open": "read_status", "ask": "answer", "end": END},
    )
    builder.add_conditional_edges(
        "read_status", lambda state: state["action"] == "open", {True: "advance", False: "plan"},
    )
    builder.add_edge("plan", "highlight")
    builder.add_edge("advance", "highlight")
    builder.add_edge("highlight", END)
    builder.add_edge("answer", END)
    return builder.compile()

