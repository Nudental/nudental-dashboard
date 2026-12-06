"""Synthetic account tests for the production-format office-assignment resolver."""
from contextlib import nullcontext
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID
import sys
import unittest


template = Path(__file__).parent / "templates/middleware/api_identity.py.in"
loader = SourceFileLoader("manager_test_identity", str(template))
spec = spec_from_loader(loader.name, loader)
identity = module_from_spec(spec)
sys.modules[loader.name] = identity
loader.exec_module(identity)

SUBJECT, FIRST, SECOND, THIRD = [str(UUID(int=n, version=4)) for n in range(1, 5)]


class FixtureResolver(identity.UserResolver):
    def __init__(self, role, primary, assignments):
        super().__init__(
            "https://fixture.supabase.co",
            "synthetic-service-key",
            lambda: nullcontext(SimpleNamespace()),
        )
        self.role = role
        self.primary = primary
        self.assignments = assignments

    def _get(self, session, path, **kwargs):
        if path == "/auth/v1/user":
            return {"id": SUBJECT}
        if path == "/rest/v1/user_profiles":
            return [{"id": SUBJECT, "role": self.role, "is_active": True,
                     "is_approved": True, "status": "Active", "office_id": self.primary}]
        if path == "/rest/v1/user_office_assignments":
            return self.assignments
        if path == "/rest/v1/role_permissions":
            return []
        raise AssertionError(path)


class OfficeAssignmentTests(unittest.TestCase):
    def test_manager_uses_primary_and_explicit_offices(self):
        cases = [
            (FIRST, [], {FIRST}),
            (None, [{"office_id": SECOND, "all_offices": False}], {SECOND}),
            (FIRST, [{"office_id": SECOND, "all_offices": False},
                     {"office_id": THIRD, "all_offices": True}], {FIRST, SECOND}),
            (None, [{"office_id": None, "all_offices": True}], set()),
            (None, [{"office_id": THIRD, "all_offices": None}], set()),
        ]
        for primary, assignments, expected in cases:
            with self.subTest(primary=primary, assignments=assignments):
                actor = FixtureResolver("office_manager", primary, assignments).resolve("synthetic")
                self.assertEqual(actor.assigned_offices, expected)
                self.assertFalse(actor.all_offices)

    def test_designated_practice_roles_keep_their_existing_scope(self):
        for role in ("super_admin", "admin", "regional_manager", "regional_clinical_manager"):
            with self.subTest(role=role):
                self.assertTrue(FixtureResolver(role, None, []).resolve("synthetic").all_offices)


if __name__ == "__main__":
    unittest.main()
