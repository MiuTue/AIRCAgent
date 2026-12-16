"""Tra cứu đoạn trích cục bộ theo điểm trưng bày và loại thông tin."""

import json
import re
import unicodedata
from pathlib import Path

DEFAULT_CORPUS = Path(__file__).resolve().parents[3] / "data" / "evidence.json"

INTENT_PATTERNS = (
    ("accuracy", r"\b(chinh xac|accuracy|sai so|f1|precision|recall|benchmark|hieu nang|phan tram|ti le dung|ty le dung|do tin cay)\b|%"),
    ("pricing", r"\b(gia bao nhieu|bao nhieu tien|gia ve|mien phi|co mat phi|ton phi|gia ban|phi su dung|bao nhieu dong|tra phi|price|pricing)\b"),
    ("demo_navigation", r"\b(webxr|chuot|ban phim|vao vr|che do vr|dieu khien)\b"),
    ("capability", r"\b(de xuat|goi y|lich trinh|hanh trinh|recommend|itinerary)\b"),
    ("showcase", r"\b(gioi thieu|trung bay|san pham gi|la gi|vqa)\b"),
)


def _normalize(question: str) -> str:
    normalized = unicodedata.normalize("NFD", question.casefold().replace("đ", "d"))
    plain = "".join(char for char in normalized if not unicodedata.combining(char))
    return re.sub(r"[^\w%]+", " ", plain).strip()


def _classify(plain: str) -> str:
    for intent, pattern in INTENT_PATTERNS:
        if re.search(pattern, plain):
            return intent
    return "unknown"


# Tên riêng giúp tránh dùng nhầm tư liệu khi khách hỏi về phòng khác.
ROOM_NAMES = {
    "ST": r"\bsmart ?travel\b",
    "CAM": r"\bsmart ?cam\b",
    "QA": r"\b(vqa|hoi dap truc quan)\b",
    "VR": r"\b(vr|ar|webxr)\b",
}


class EvidenceIndex:
    def __init__(self, path: Path = DEFAULT_CORPUS):
        corpus = json.loads(path.read_text(encoding="utf-8"))
        self._documents = corpus["documents"]
        self._chunks = {}
        self._keywords = {}
        self._source_intents = {}
        for chunk in corpus["chunks"]:
            key = (chunk["exhibit_id"], chunk["intent"])
            source_id = chunk["source_id"]
            if source_id in self._source_intents:
                raise ValueError(f"Duplicate source_id: {source_id}")
            if chunk["document_id"] not in self._documents:
                raise ValueError(f"Unknown document for source_id: {source_id}")
            self._source_intents[source_id] = key
            self._chunks.setdefault(key, []).append(chunk)
            for keyword in chunk.get("keywords", []):
                self._keywords.setdefault(chunk["exhibit_id"], []).append((_normalize(keyword), chunk))

    def lookup(self, exhibit_id: str, question: str) -> dict:
        normalized = _normalize(question)
        intent = _classify(normalized)
        # Câu hỏi về chỉ số/giá cần bằng chứng đúng loại, kể cả khi nhắc tới ví dụ.
        if any(room != exhibit_id and re.search(pattern, normalized)
               for room, pattern in ROOM_NAMES.items()):
            intent = "other_room"
        elif intent not in ("accuracy", "pricing"):
            keywords = [
                (len(keyword), chunk["intent"])
                for keyword, chunk in self._keywords.get(exhibit_id, [])
                if f" {keyword} " in f" {normalized} "
            ]
            if keywords:
                intent = max(keywords, key=lambda item: item[0])[1]
        candidates = self._chunks.get((exhibit_id, intent), [])
        selected = candidates[0] if candidates else None
        source_id = selected["source_id"] if selected else None
        if selected:
            answer = selected["answer"]
        elif intent == "other_room":
            answer = "Câu hỏi có nhắc đến phòng khác. Hãy đến đúng phòng để mình tra cứu tư liệu của điểm đó."
        elif intent == "pricing":
            answer = "Kho tư liệu của điểm này chưa có thông tin về giá hoặc phí sử dụng."
        elif intent == "accuracy":
            answer = "Kho tư liệu hiện chưa có số liệu độ chính xác hoặc phương pháp đánh giá cho điểm này."
        else:
            answer = "Kho tư liệu hiện chưa có đoạn trích trả lời câu hỏi này."

        return {
            "answer": answer,
            "source_id": source_id,
            "quote": selected["quote"] if selected else None,
            "source": (
                {**self._documents[selected["document_id"]], "locator": selected["locator"]}
                if selected else None
            ),
            "trace": {
                "tool": "lookup_evidence",
                "input": {"exhibit_id": exhibit_id, "intent": intent},
                "result": {
                    "candidate_source_ids": [chunk["source_id"] for chunk in candidates],
                    "source_id": source_id,
                    "outcome": "grounded" if selected else "insufficient_evidence",
                },
            },
        }
