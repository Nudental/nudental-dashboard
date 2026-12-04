"""Defense in depth for the reviewed offline tests, not a hostile-code sandbox."""
import os
from pathlib import Path
import socket
import sys


DNS_EVENTS = frozenset({
    'socket.getaddrinfo', 'socket.gethostbyname',
    'socket.gethostbyaddr', 'socket.getnameinfo',
})
EXTERNAL_EVENTS = DNS_EVENTS | {
    'socket.connect', 'socket.connect_ex', 'socket.sendto', 'socket.sendmsg',
    'socket.bind', 'subprocess.Popen', 'os.system', 'sqlite3.connect',
}


class ProhibitedEffect(RuntimeError):
    pass


class SideEffectGuard:
    def __init__(self, output):
        self.output = Path(output).resolve()
        self.blocked = []

    def deny(self, event):
        self.blocked.append(event)
        raise ProhibitedEffect('External side effect prohibited: ' + event)

    def __call__(self, event, values):
        if event in EXTERNAL_EVENTS:
            self.deny(event)
        if event == 'open' and values and isinstance(values[0], (str, bytes)):
            path = Path(os.fsdecode(values[0])).resolve()
            parts = set(path.parts)
            if '.config' in parts or ('.openclaw' in parts and '.venv' not in parts):
                self.deny('production-file')
            mode = values[1] if len(values) > 1 else None
            flags = values[2] if len(values) > 2 else 0
            writing = (isinstance(mode, str) and any(s in mode for s in 'wax+')) or (
                isinstance(flags, int) and flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC))
            if writing and not path.is_relative_to(self.output):
                self.deny('outside-output-write')


def check_dns_guard(guard):
    """Exercise real socket APIs; a second hook prevents DNS if the first fails.

    Expected denials are reported separately from unexpected suite effects.
    Hooks remain installed for the process lifetime.
    """
    def last_resort(event, values):
        if event in DNS_EVENTS:
            raise RuntimeError('Primary DNS guard failed its self-test')
    sys.addaudithook(last_resort)
    checks = [
        ('getaddrinfo', lambda: socket.getaddrinfo('example.invalid', 443)),
        ('gethostbyname', lambda: socket.gethostbyname('example.invalid')),
        ('gethostbyname_ex', lambda: socket.gethostbyname_ex('example.invalid')),
        ('gethostbyaddr', lambda: socket.gethostbyaddr('192.0.2.1')),
        ('getnameinfo', lambda: socket.getnameinfo(('192.0.2.1', 443), 0)),
    ]
    start = len(guard.blocked)
    results = []
    for name, call in checks:
        before = len(guard.blocked)
        try:
            call()
        except ProhibitedEffect:
            if len(guard.blocked) != before + 1 or guard.blocked[-1] not in DNS_EVENTS:
                raise RuntimeError('Unexpected DNS self-test denial')
            results.append({'api': name, 'blocked_event': guard.blocked[-1]})
        else:
            raise RuntimeError('DNS self-test was not blocked')
    del guard.blocked[start:]
    return results
