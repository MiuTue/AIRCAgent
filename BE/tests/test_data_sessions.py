import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID

from app.agent.tools.evidence import EvidenceIndex
from app.sessions.log import DEFAULT_CATALOG, SessionLog
from app.sessions.report import build_session_report


class SessionDataTests(unittest.TestCase):
    def test_catalog_preserves_assignment_and_places_points_in_their_rooms(self):
        catalog = json.loads(DEFAULT_CATALOG.read_text(encoding="utf-8"))
        exhibits = catalog["exhibits"]
        self.assertEqual(
            [(item["id"], item["name"], item["area"], item["topic"], item["duration_s"])
             for item in exhibits],
            [
                ("ST", "AIRC-SmartTravel", "Làm việc", "Du lịch", 120),
                ("VR", "Tham quan ảo VR/AR", "Họp", "Du lịch", 180),
                ("QA", "Hỏi đáp trực quan", "Làm việc", "Du lịch", 90),
                ("CAM", "AIRC-SmartCam", "Họp", "Camera", 120),
            ],
        )
        self.assertEqual([item["priority"] for item in exhibits], [1, 2, 3, 4])
        rooms = {room["id"]: room for room in catalog["scene"]["rooms"]}
        for item in exhibits:
            room = rooms[item["room_id"]]
            display = item["display"]
            min_x, min_z = room["min_xz"]
            max_x, max_z = room["max_xz"]
            x, y, z = display["position"]
            width, height, depth = display["size_m"]
            self.assertEqual(y - height / 2, 0)
            self.assertTrue(min_x < x - width / 2 < x + width / 2 < max_x)
            self.assertTrue(min_z < z - depth / 2 < z + depth / 2 < max_z)

    def test_t2_records_both_answers_and_debits_each_card_once(self):
        with TemporaryDirectory() as directory:
            session = SessionLog(
                Path(directory), topic="Du lịch", budget_s=300,
                mode="adaptive", initial_route=["ST", "VR"],
            )
            evidence = EvidenceIndex()
            self.assertTrue(session.opened("ST"))
            self.assertFalse(session.opened("ST"))
            question = "SmartTravel đề xuất gì?"
            supported = session.answer("ST", question, evidence)
            unsupported = session.answer("ST", "SmartTravel co do chinh xac bao nhieu?", evidence)
            self.assertEqual(supported["source_id"], "ST-REPORT-TOUR-BUILDER")
            self.assertTrue(supported["quote"])
            self.assertIsNone(unsupported["source_id"])
            self.assertIsNone(unsupported["quote"])
            self.assertTrue(session.block_and_plan("VR", ["QA"]))
            with self.assertRaises(ValueError):
                session.opened("VR")
            self.assertTrue(session.opened("QA"))
            report = session.end("completed")
            self.assertEqual(report["initial_route"], ["ST", "VR"])
            self.assertEqual(report["viewed"], ["ST", "QA"])
            self.assertEqual(report["remaining_s"], 90)
            self.assertEqual(report["route_changes"][0]["blocked_exhibit_id"], "VR")
            raw = session.path.read_text(encoding="utf-8")
            self.assertNotIn(question, raw)
            self.assertNotIn(supported["answer"], raw)
            saved = json.loads(raw)
            self.assertEqual(UUID(saved["session_id"]).version, 4)
            self.assertEqual(build_session_report(saved), report)
            events = saved["events"]
            self.assertEqual([item["type"] for item in events],
                             ["start", "plan", "open", "answer", "answer", "blocked", "plan", "open", "end"])
            self.assertEqual([item["seq"] for item in events], list(range(1, 10)))
            timestamps = [item["t_ms"] for item in events]
            self.assertEqual(timestamps[0], 0)
            self.assertEqual(timestamps, sorted(timestamps))
            self.assertIsNone(events[4]["source_id"])
            self.assertEqual(session.end("completed"), report)

    def test_closing_only_point_still_saves_empty_plan(self):
        with TemporaryDirectory() as directory:
            for mode in ("adaptive", "fixed"):
                with self.subTest(mode=mode):
                    session = SessionLog(
                        Path(directory), topic="Camera", budget_s=120,
                        mode=mode, initial_route=["CAM"],
                    )
                    self.assertTrue(session.block_and_plan("CAM", []))
                    self.assertFalse(session.block_and_plan("CAM", []))
                    events = json.loads(session.path.read_text(encoding="utf-8"))["events"]
                    self.assertEqual(events[-2]["type"], "blocked")
                    self.assertEqual(events[-1]["type"], "plan")
                    self.assertEqual(events[-1]["route"], [])
                    self.assertEqual(session.report()["remaining_s"], 120)
