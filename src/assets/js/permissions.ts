type Role = {
  metadata?: { name?: string; annotations?: Record<string, string> };
};

// 与 Halo 2.27.2 ui/src/utils/role.ts 的入口规则一致；服务端仍负责授权。
export function canAccessConsole(roles: Role[]): boolean {
  if (roles.some((role) => role.metadata?.name === "super-role")) return true;
  return !(
    roles.length > 0 &&
    roles.every(
      (role) =>
        role.metadata?.annotations?.["rbac.authorization.halo.run/disallow-access-console"] ===
        "true",
    )
  );
}
