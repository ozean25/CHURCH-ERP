export const TENANT_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TenantRequestLike = {
  headers?: Record<string, string | string[] | undefined>;
  params?: Record<string, string | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: Record<string, string | undefined>;
  tenantId?: string;
};

export function normalizeTenantId(
  tenantId: string | string[] | undefined,
): string | undefined {
  if (typeof tenantId === 'string') {
    const trimmedTenantId = tenantId.trim();
    return trimmedTenantId || undefined;
  }

  if (Array.isArray(tenantId) && tenantId.length > 0) {
    return normalizeTenantId(tenantId[0]);
  }

  return undefined;
}

export function getTenantIdFromRequest(
  request: TenantRequestLike,
): string | undefined {
  const candidate =
    normalizeTenantId(request.headers?.['x-tenant-id']) ??
    normalizeTenantId(request.headers?.['X-Tenant-Id']) ??
    normalizeTenantId(request.params?.tenantId) ??
    normalizeTenantId(request.query?.tenantId) ??
    normalizeTenantId(request.body?.tenantId) ??
    normalizeTenantId(request.tenantId);

  if (!candidate) {
    return undefined;
  }

  return TENANT_UUID_PATTERN.test(candidate) ? candidate : undefined;
}
