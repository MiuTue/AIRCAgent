"""Công cụ chỉ đọc của agent tham quan."""

from langchain_core.tools import tool


def make_status_tool(exhibits: dict[str, dict], closed: list[str], viewed: list[str], topic: str):
    @tool
    def get_exhibit_status() -> list[dict]:
        """Đọc trạng thái, chủ đề, độ ưu tiên và thời lượng của các điểm chưa xem cùng chủ đề."""
        return [
            {
                "id": point["id"],
                "status": "closed" if point["id"] in closed else "open",
                "priority": point["priority"],
                "duration_s": point["duration_s"],
            }
            for point in exhibits.values()
            if point["topic"] == topic and point["id"] not in viewed
        ]

    return get_exhibit_status


def make_evidence_tool(evidence, exhibit_id: str, question: str):
    @tool
    def lookup_evidence() -> dict:
        """Tra cứu căn cứ cho câu hỏi và điểm đang xem trong phiên hiện tại."""
        return evidence.lookup(exhibit_id, question)

    return lookup_evidence


def make_highlight_tool(exhibits: dict[str, dict]):
    @tool
    def highlight_exhibit(exhibit_id: str | None) -> dict:
        """Trả mã và tọa độ đứng xem cho FE. Null yêu cầu xóa đánh dấu hiện tại."""
        return {
            "exhibit_id": exhibit_id,
            "approach_floor_position": (
                exhibits[exhibit_id]["display"]["approach_floor_position"] if exhibit_id else None
            ),
        }

    return highlight_exhibit
