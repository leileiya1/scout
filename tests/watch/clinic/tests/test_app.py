import unittest

from app.billing import invoice_total
from app.importer import load_record
from app.lookup import service_name
from app.profile import display_name
from app.report import monthly_count
from app.visits import average_wait
from app.worker import next_reminder


class AppTest(unittest.TestCase):
    def test_wait(self):
        self.assertEqual(average_wait([{"waited": 10}, {"waited": 20}]), 15)

    def test_name(self):
        self.assertEqual(display_name({"name": "Amy Li", "nickname": "Amy"}), "Amy")

    def test_invoice(self):
        self.assertEqual(invoice_total({"lines": [{"cents": 500}], "discount": 100}), 400)

    def test_record(self):
        self.assertEqual(load_record('{"id": 7, "result": "ok"}'), {"id": 7, "result": "ok"})

    def test_monthly(self):
        self.assertEqual(monthly_count([{"count": "3"}, {"count": "4"}]), 7)

    def test_reminder(self):
        self.assertEqual(next_reminder(["call Amy"]), "call Amy")

    def test_service(self):
        self.assertEqual(service_name("A01"), "checkup")


if __name__ == "__main__":
    unittest.main()
