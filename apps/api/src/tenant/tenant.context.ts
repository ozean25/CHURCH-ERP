import { AsyncLocalStorage } from 'node:async_hooks';

const tenantContextStorage = new AsyncLocalStorage<{ tenantId?: string; organizationId?: string }>();

export function runWithTenantContext<T>(context: { tenantId?: string; organizationId?: string }, callback: () => T): T {
  return tenantContextStorage.run(context, callback);
}

export function getCurrentTenantContext() {
  return tenantContextStorage.getStore();
}
