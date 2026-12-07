export const roles = ["owner", "admin"] as const;
export type AppRole = (typeof roles)[number];
export const permissions = {
  records: ["owner", "admin"],
  settings: ["owner"],
  notifications: ["owner"],
  backup: ["owner"],
  access: ["owner"],
} as const;
export type Permission = keyof typeof permissions;
export function isAppRole(value: unknown): value is AppRole {
  return value === "owner" || value === "admin";
}
export function can(role: unknown, permission: Permission): boolean {
  return (
    isAppRole(role) &&
    (permissions[permission] as readonly AppRole[]).includes(role)
  );
}
export class AccessError extends Error {
  constructor(
    public status: 401 | 403 | 503,
    message: string,
  ) {
    super(message);
    this.name = "AccessError";
  }
}
