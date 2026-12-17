export const PLATFORM_ROLES = ["SUPER_ADMIN", "ADMIN", "CAMPAIGN_MANAGER", "ANALYST", "AGENT", "API_USER"] as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[number];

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
  | "conversation:write"
  | "conversation:assign"
  | "admin:write";

const rolePermissions: Record<PlatformRole, readonly Permission[]> = {
  SUPER_ADMIN: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read", "contact:write", "template:read", "template:write", "analytics:read", "operations:read", "conversation:read", "conversation:write", "conversation:assign", "admin:write"],
  ADMIN: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read", "contact:write", "template:read", "template:write", "analytics:read", "operations:read", "conversation:read", "conversation:write", "conversation:assign", "admin:write"],
  CAMPAIGN_MANAGER: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read", "contact:write", "template:read", "template:write", "analytics:read"],
  ANALYST: ["campaign:read", "contact:read", "template:read", "analytics:read"],
  AGENT: ["conversation:read", "conversation:write", "conversation:assign"],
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

export function permissionsOf(context: AuthorizationContext): readonly Permission[] {
  return [...new Set(context.roles.flatMap((role) => rolePermissions[role]))];
}

export function requirePermission(context: AuthorizationContext, permission: Permission): void {
  if (!can(context, permission)) {
    throw new Error(`Permission denied: ${permission}`);
  }
}
