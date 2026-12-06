// Test-only useRolePermissions: the state the test sets. Like the real hook it
// holds React state, so hook-order mistakes in a page surface here as they do live.
import { useState } from 'react';
export default function useRolePermissions() { useState(null); return globalThis.__gate.perms; }
