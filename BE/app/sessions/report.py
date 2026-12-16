"""Dựng báo cáo từ nhật ký phiên đã lưu."""

from typing import Literal

PlanReason = Literal["initial", "point_closed", "status_changed", "no_eligible_point", "fixed_route_stopped"]
EndReason = Literal["completed", "no_eligible_point", "fixed_route_stopped", "visitor_ended"]

REASONS = {
    "initial": "Tuyến đề xuất ban đầu.",
    "point_closed": "Điểm tạm đóng. Agent tính lại tuyến từ các điểm còn hợp lệ.",
    "status_changed": "Điểm tạm đóng. Tuyến còn lại vẫn đi được theo kế hoạch.",
    "no_eligible_point": "Không còn điểm đang mở, đúng chủ đề và phù hợp với quỹ còn lại.",
    "fixed_route_stopped": "Chế độ giữ tuyến dừng trước điểm đã đóng.",
    "completed": "Đã hoàn tất tuyến tham quan.",
    "visitor_ended": "Khách kết thúc phiên.",
}


def build_session_report(log: dict) -> dict:
    start = log["events"][0]
    remaining = start["budget_s"]
    initial_route = None
    current_route = []
    viewed = []
    route_changes = []
    end_reason = None
    for event in log["events"]:
        match event["type"]:
            case "plan":
                current_route = list(event["route"])
                if initial_route is None:
                    initial_route = current_route.copy()
                else:
                    route_changes.append({
                        "plan_seq": event["seq"],
                        "blocked_exhibit_id": event["blocked_exhibit_id"],
                        "reason": event["reason"],
                        "explanation": REASONS[event["reason"]],
                        "route": current_route.copy(),
                    })
            case "open":
                exhibit_id = event["exhibit_id"]
                viewed.append(exhibit_id)
                remaining -= event["duration_s"]
                if exhibit_id in current_route:
                    current_route.remove(exhibit_id)
            case "end":
                end_reason = event["reason"]

    return {
        "session_id": log["session_id"],
        "topic": start["topic"],
        "budget_s": start["budget_s"],
        "initial_route": initial_route,
        "viewed": viewed,
        "route_changes": route_changes,
        "remaining_s": remaining,
        "remaining_route": current_route,
        "end_reason": end_reason,
        "end_explanation": REASONS[end_reason] if end_reason else None,
    }
