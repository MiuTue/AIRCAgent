import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi.testclient import TestClient
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from app.agent.service import TourService
from app.main import create_app

SCENARIOS = Path(__file__).resolve().parents[1] / "data" / "scenarios.json"


class ScriptedModel(BaseChatModel):
    proposed_route: list[str]

    @property
    def _llm_type(self):
        return "scripted-tour-test"

    def bind_tools(self, tools, **kwargs):
        return self

    def _generate(self, messages, **kwargs):
        if any(isinstance(message, ToolMessage) for message in messages):
            reply = AIMessage(content=json.dumps({"route": self.proposed_route}))
        else:
            reply = AIMessage(content="", tool_calls=[{
                "name": "get_exhibit_status", "args": {}, "id": "read-status",
            }])
        return ChatResult(generations=[ChatGeneration(message=reply)])


class UnavailableModel(ScriptedModel):
    def _generate(self, messages, **kwargs):
        raise TimeoutError("local model timed out")


class AgentApiTests(unittest.TestCase):
    @staticmethod
    def _action(client, session, **action):
        response = client.post(f'/api/sessions/{session["session_id"]}/actions', json=action)
        if response.status_code != 200:
            raise AssertionError(response.text)
        return response.json()

    def test_both_modes_across_assignment_scenarios(self):
        expected = {
            "T1": (["ST", "VR"], ["ST", "VR"], 0, 0),
            "T2": (["ST"], ["ST", "QA"], 180, 90),
            "T3": ([], ["VR", "QA"], 300, 30),
            "T4": ([], [], 120, 120),
        }
        targets = {"fixed": 0, "adaptive": 0}
        with TemporaryDirectory() as directory:
            client = TestClient(create_app(TourService(Path(directory))))
            for case in json.loads(SCENARIOS.read_text(encoding="utf-8")):
                for mode, mode_index in (("fixed", 0), ("adaptive", 1)):
                    with self.subTest(case=case["id"], mode=mode):
                        result = client.post("/api/sessions", json={
                            "topic": case["topic"], "budget_s": case["budget_s"], "mode": mode,
                        }).json()
                        self.assertEqual(result["highlight"]["exhibit_id"], result["next_exhibit_id"])
                        change = case["close"]
                        if change and change["after_open"] is None:
                            result = self._action(client, result, action="block", exhibit_id=change["exhibit_id"])
                        while exhibit_id := result["next_exhibit_id"]:
                            result = self._action(client, result, action="open", exhibit_id=exhibit_id)
                            if case["id"] == "T2" and exhibit_id == "ST":
                                for question, source_id in (
                                    ("SmartTravel đề xuất gì?", "ST-REPORT-TOUR-BUILDER"),
                                    ("SmartTravel có độ chính xác bao nhiêu?", None),
                                ):
                                    result = self._action(client, result, action="ask", exhibit_id="ST", question=question)
                                    self.assertEqual(result["answer"]["source_id"], source_id)
                                    self.assertEqual(result["tools"][0]["tool"], "lookup_evidence")
                            if change and change["after_open"] == exhibit_id:
                                result = self._action(client, result, action="block", exhibit_id=change["exhibit_id"])
                        report = self._action(client, result, action="end")
                        self.assertEqual(report["viewed"], expected[case["id"]][mode_index])
                        self.assertEqual(report["remaining_s"], expected[case["id"]][2 + mode_index])
                        self.assertTrue(report["end_explanation"])
                        base = f'/api/sessions/{report["session_id"]}'
                        log = client.get(f"{base}/log").json()
                        if change:
                            events = log["events"]
                            blocked_at = next(i for i, evt in enumerate(events) if evt["type"] == "blocked")
                            self.assertEqual(events[blocked_at + 1]["type"], "plan")
                            self.assertEqual(events[blocked_at]["exhibit_id"], change["exhibit_id"])
                        if case["id"] == "T2":
                            saved_answers = [evt["source_id"] for evt in log["events"] if evt["type"] == "answer"]
                            self.assertEqual(saved_answers, ["ST-REPORT-TOUR-BUILDER", None])
                        if report["viewed"] == expected[case["id"]][1]:
                            targets[mode] += 1
            self.assertEqual(targets, {"fixed": 2, "adaptive": 4})

    def test_react_proposal_is_verified_and_failures_preserve_rule_route(self):
        with TemporaryDirectory() as directory:
            for model, planner in (
                (ScriptedModel(proposed_route=["ST", "VR"]), "react_verified"),
                (ScriptedModel(proposed_route=["CAM", "ST"]), "rules_fallback"),
                (UnavailableModel(proposed_route=[]), "rules_fallback"),
            ):
                with self.subTest(planner=planner, model=type(model).__name__):
                    service = TourService(Path(directory), model=model)
                    response = service.start("Du lịch", 300, "adaptive")
                    self.assertEqual(response["planner"], planner)
                    self.assertEqual(response["remaining_route"], ["ST", "VR"])
                    self.assertEqual(response["remaining_s"], 300)

    def test_changed_budget_and_log_are_visible_across_api_instances(self):
        with TemporaryDirectory() as directory:
            service = TourService(Path(directory))
            session = service.start("Du lịch", 210, "adaptive")
            self.assertEqual(session["initial_route"], ["ST", "QA"])
            with self.assertRaises(ValueError):
                service.turn(session["session_id"], "open", exhibit_id="VR")
            first = service.turn(session["session_id"], "open", exhibit_id="ST")
            self.assertEqual(first["remaining_s"], 90)
            self.assertEqual(first["card"]["id"], "ST")
            duplicate = service.turn(session["session_id"], "open", exhibit_id="ST")
            self.assertEqual(duplicate["remaining_s"], 90)
            read_only = TourService(Path(directory))
            self.assertEqual(read_only.report(session["session_id"])["viewed"], ["ST"])

    def test_room_questions_work_before_opening_and_keep_visit_budget(self):
        with TemporaryDirectory() as directory:
            client = TestClient(create_app(TourService(Path(directory))))
            for exhibit_id, question, source in (
                ("ST", "Hệ thống cần thông tin đầu vào nào?", "ST-REPORT-INPUTS"),
                ("VR", "VR khác AR thế nào?", "VR-MDN-COMPARISON"),
                ("QA", "VQA nhận đầu vào và trả gì?", "QA-VQA-IO"),
                ("CAM", "Theo dõi đa camera gặp khó khăn gì?", "CAM-ITI-TRACKING"),
            ):
                with self.subTest(exhibit_id=exhibit_id):
                    response = client.post(f"/api/exhibits/{exhibit_id}/ask", json={"question": question})
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.json()["source_id"], source)
                    self.assertTrue(response.json()["quote"])
            demo = client.post("/api/exhibits/QA/ask", json={"question": "Có bao nhiêu khối xanh?"}).json()
            self.assertEqual(demo["source"]["kind"], "simulated_room_context")
            self.assertEqual(list(Path(directory).glob("*.json")), [])
            tour = client.post("/api/sessions", json={"topic": "Du lịch", "budget_s": 300}).json()
            asked = self._action(client, tour, action="ask", exhibit_id="CAM", question="Trạm camera minh họa gì?")
            self.assertEqual(asked["answer"]["source_id"], "CAM-DEMO-STATION")
            self.assertEqual(asked["remaining_s"], 300)
            self.assertEqual(asked["viewed"], [])
            base = f'/api/sessions/{tour["session_id"]}'
            events = client.get(f"{base}/log").json()["events"]
            self.assertEqual([event["type"] for event in events], ["start", "plan", "answer"])
            blocked = self._action(client, tour, action="block", exhibit_id="CAM")
            self.assertIn("CAM", blocked["closed"])
            self.assertEqual(
                client.post(f"{base}/actions", json={
                    "action": "ask", "exhibit_id": "CAM", "question": "Camera thông minh là gì?",
                }).status_code,
                400,
            )

    def test_route_explains_projected_budget_and_replanning(self):
        with TemporaryDirectory() as directory:
            service = TourService(Path(directory))
            short = service.start("Du lịch", 210, "adaptive")
            self.assertIn("Bỏ qua VR vì cần 180 giây, quỹ dự kiến còn 90 giây", short["explanation"])
            self.assertIn("Chọn QA (90 giây)", short["explanation"])
            self.assertEqual(short["remaining_s"], 210)
            sid = service.start("Du lịch", 300, "adaptive")["session_id"]
            service.turn(sid, "open", exhibit_id="ST")
            changed = service.turn(sid, "block", exhibit_id="VR")
            self.assertIn("VR đang đóng", changed["explanation"])
            self.assertIn("Chọn QA (90 giây)", changed["explanation"])
            self.assertEqual(changed["remaining_s"], 180)

    def test_room_paraphrases_and_unsupported_questions(self):
        with TemporaryDirectory() as directory:
            service = TourService(Path(directory))
            for room, question, expected in (
                ("ST", "Mình cần cung cấp những gì?", "ST-REPORT-INPUTS"),
                ("ST", "Smart Travel lam gi?", "ST-REPORT-TOUR-BUILDER"),
                ("VR", "Không có kính thì xem được không?", "VR-BRIEF-WEBXR"),
                ("QA", "VQA hoạt động ra sao?", "QA-VQA-IO"),
                ("CAM", "Khi bị che thì sao?", "CAM-ITI-TRACKING"),
                ("ST", "SmartCam là gì?", None),
                ("ST", "Lên lịch có mất phí không?", None),
                ("ST", "Tỷ lệ đúng khi đề xuất là bao nhiêu?", None),
            ):
                with self.subTest(room=room, question=question):
                    result = service.room_answer(room, question)
                    self.assertEqual(result["source_id"], expected)
                    self.assertEqual(bool(result["quote"]), bool(expected))
                    self.assertNotIn(question, json.dumps(result["trace"], ensure_ascii=False))
