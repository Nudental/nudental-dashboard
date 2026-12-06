import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import useRolePermissions from '../hooks/useRolePermissions';
import { AccessDenied } from '../hooks/useRbacGuard';

// Page-level authorization that never changes a page's hook order.
// The gate decides first; the page body mounts only for an allowed, loaded,
// current principal, and is re-mounted (fresh state, fresh requests) when the
// signed-in account or its role changes. Nothing is requested while held or
// denied. `allow(profile, hasPermission)` must not widen any existing rule.
export default function PageAccessGate({ allow, deniedMessage, label = 'page', children }) {
  const { user, userProfile } = useAuth();
  const { hasPermission, loading } = useRolePermissions();
  const current = Boolean(user?.id && userProfile?.id === user.id);
  if (!current || loading) {
    return <div className="flex items-center justify-center h-64 text-sm text-muted-foreground" role="status">Checking access to {label}…</div>;
  }
  if (!allow(userProfile, hasPermission)) return <AccessDenied message={deniedMessage} />;
  return <React.Fragment key={`${userProfile.id}\0${userProfile.role}`}>{children}</React.Fragment>;
}
