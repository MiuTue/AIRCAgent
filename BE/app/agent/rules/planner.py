"""Lập tuyến theo ưu tiên và quỹ thời gian của cả chuyến."""


def plan_with_reasons(candidates: list[dict], remaining_s: int, slots: int) -> tuple[list[str], str]:
    route = []
    reasons = []
    for point in sorted(candidates, key=lambda item: item["priority"]):
        if len(route) >= slots:
            break
        code, cost = point["id"], point["duration_s"]
        if point["status"] != "open":
            reasons.append(f"{code} đang đóng.")
        elif cost > remaining_s:
            reasons.append(f"Bỏ qua {code} vì cần {cost} giây, quỹ dự kiến còn {remaining_s} giây.")
        else:
            route.append(code)
            remaining_s -= cost
            reasons.append(f"Chọn {code} ({cost} giây).")
    return route, " ".join(reasons)

def plan_route(candidates: list[dict], remaining_s: int, slots: int) -> list[str]:
    return plan_with_reasons(candidates, remaining_s, slots)[0]
