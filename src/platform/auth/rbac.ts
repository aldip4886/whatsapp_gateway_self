export type PlatformRole = "SUPER_ADMIN" | "ADMIN" | "CAMPAIGN_MANAGER" | "ANALYST" | "API_USER";

export type Permission =
  | "campaign:read"
  | "campaign:write"
  | "campaign:dispatch"
  | "contact:read"
  | "contact:write"
  | "template:read"
  | "template:write"
  | "analytics:read"
  | "operations:read"
  | "conversation:read"
  | "admin:write";

const rolePermissions: Record<PlatformRole, readonly Permission[]> = {
  SUPER_ADMIN: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read", "contact:write", "template:read", "template:write", "analytics:read", "operations:read", "conversation:read", "admin:write"],
  ADMIN: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read", "contact:write", "template:read", "template:write", "analytics:read", "operations:read", "conversation:read", "admin:write"],
  CAMPAIGN_MANAGER: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read", "contact:write", "template:read", "template:write", "analytics:read"],
  ANALYST: ["campaign:read", "contact:read", "template:read", "analytics:read"],
  API_USER: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read"],
};

export type AuthorizationContext = {
  userId: string;
  organizationId: string;
  wabaId?: string;
  senderId?: string;
  roles: readonly PlatformRole[];
};

export function can(context: AuthorizationContext, permission: Permission): boolean {
  return context.roles.some((role) => rolePermissions[role].includes(permission));
}

export function requirePermission(context: AuthorizationContext, permission: Permission): void {
  if (!can(context, permission)) {
    throw new Error(`Permission denied: ${permission}`);
  }
}
