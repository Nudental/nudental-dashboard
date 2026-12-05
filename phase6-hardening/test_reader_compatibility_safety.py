"""Offline package and audit-guard regressions; synthetic scratch mutations only."""
import ast
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest

from reader_compatibility_guard import DNS_EVENTS, EXTERNAL_EVENTS, ProhibitedEffect, SideEffectGuard


BASE=Path(__file__).resolve().parent.parent
INPUTS=Path(os.environ['NDASH_COMPAT_INPUTS'])
spec=importlib.util.spec_from_file_location('package_preparation',BASE/'tools/prepare-reader-compatibility.py')
preparation=importlib.util.module_from_spec(spec)
spec.loader.exec_module(preparation)


class PackageTests(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.helper=BASE/'phase6-hardening/api_reader_compatibility.py'
        self.original={name:preparation.candidate(name,(INPUTS/name).read_bytes()) for name in preparation.REVIEWED_SHA256}
        self.original['api_reader_compatibility.py']=self.helper.read_bytes()
        for name,data in self.original.items():(self.root/name).write_bytes(data)

    def check(self):
        return preparation.verify_package(self.root,INPUTS,self.helper)

    def test_complete_package_passes_without_importing_entry_files(self):
        self.assertEqual(set(self.check()),set(self.original))

    def test_any_missing_payload_is_rejected(self):
        for name,data in self.original.items():
            path=self.root/name;path.unlink()
            with self.assertRaisesRegex(ValueError,'Incomplete or mismatched'):self.check()
            path.write_bytes(data)

    def test_tampered_and_unpatched_payloads_are_rejected(self):
        for name,data in self.original.items():
            path=self.root/name;path.write_bytes(data+b'\n# synthetic corruption\n')
            with self.assertRaises(ValueError):self.check()
            if name in preparation.REVIEWED_SHA256:
                path.write_bytes((INPUTS/name).read_bytes())
                with self.assertRaises(ValueError):self.check()
            path.write_bytes(data)

    def test_symlinked_payload_is_rejected(self):
        path=self.root/'api_reader_compatibility.py';path.unlink();path.symlink_to(self.helper)
        with self.assertRaises(ValueError):self.check()


class GuardTests(unittest.TestCase):
    def setUp(self):
        self.root=Path(tempfile.gettempdir()).resolve()
        self.guard=SideEffectGuard(self.root)

    def test_dns_and_other_external_events_are_denied(self):
        self.assertEqual(len(DNS_EVENTS),4)
        for event in EXTERNAL_EVENTS:
            with self.assertRaises(ProhibitedEffect):self.guard(event,())
        self.assertEqual(len(self.guard.blocked),len(EXTERNAL_EVENTS))

    def test_production_files_denied_but_installed_venv_dependencies_readable(self):
        for path in ['/home/synthetic/.config/private.json','/home/synthetic/.openclaw/workspace/live.py',
                     '/home/synthetic/.config/.venv/private.json']:
            with self.assertRaises(ProhibitedEffect):self.guard('open',(path,'r',0))
        self.guard('open',('/home/synthetic/.openclaw/workspace/.venv/lib/installed.py','r',0))

    def test_output_write_boundary_is_enforced(self):
        self.guard('open',(str(self.root/'synthetic.txt'),'w',os.O_WRONLY|os.O_CREAT))
        for mode,flags in [('r+',os.O_RDWR),('w',os.O_WRONLY),('a',os.O_APPEND|os.O_WRONLY)]:
            with self.assertRaises(ProhibitedEffect):
                self.guard('open',(str(self.root.parent/'outside-synthetic.txt'),mode,flags))


if __name__=='__main__':unittest.main()
