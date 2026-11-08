export const TENANT_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TenantRequestLike = {
  tenantId?: string;
};

export function getTenantIdFromRequest(
  request: TenantRequestLike,
): string | undefined {
  const tenantId = request.tenantId?.trim();
  if (!tenantId || !TENANT_UUID_PATTERN.test(tenantId)) {
    return undefined;
  }

  return tenantId;
}
