import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { TENANT_UUID_PATTERN } from '../tenant/tenant-context';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async withTenant<T>(
    tenantId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const normalizedTenantId = tenantId.trim();

    if (!TENANT_UUID_PATTERN.test(normalizedTenantId)) {
      throw new TypeError('Tenant context must be a UUID');
    }

    return this.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT set_config('app.tenant_id', ${normalizedTenantId}, true)
      `;

      return operation(transaction);
    });
  }

  async withUserAccount<T>(
    userAccountId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const normalizedUserAccountId = userAccountId.trim();

    if (!TENANT_UUID_PATTERN.test(normalizedUserAccountId)) {
      throw new TypeError('User account context must be a UUID');
    }

    return this.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT set_config('app.user_account_id', ${normalizedUserAccountId}, true)
      `;

      return operation(transaction);
    });
  }

  async withTenantAndUserAccount<T>(
    tenantId: string,
    userAccountId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const normalizedTenantId = tenantId.trim();
    const normalizedUserAccountId = userAccountId.trim();

    if (!TENANT_UUID_PATTERN.test(normalizedTenantId)) {
      throw new TypeError('Tenant context must be a UUID');
    }
    if (!TENANT_UUID_PATTERN.test(normalizedUserAccountId)) {
      throw new TypeError('User account context must be a UUID');
    }

    return this.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT set_config('app.tenant_id', ${normalizedTenantId}, true)
      `;
      await transaction.$queryRaw`
        SELECT set_config('app.user_account_id', ${normalizedUserAccountId}, true)
      `;

      return operation(transaction);
    });
  }

  async withTenantOrganizationAndUserAccount<T>(
    tenantId: string,
    organizationId: string,
    userAccountId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const normalizedTenantId = tenantId.trim();
    const normalizedOrganizationId = organizationId.trim();
    const normalizedUserAccountId = userAccountId.trim();

    if (!TENANT_UUID_PATTERN.test(normalizedTenantId)) {
      throw new TypeError('Tenant context must be a UUID');
    }
    if (!TENANT_UUID_PATTERN.test(normalizedOrganizationId)) {
      throw new TypeError('Organization context must be a UUID');
    }
    if (!TENANT_UUID_PATTERN.test(normalizedUserAccountId)) {
      throw new TypeError('User account context must be a UUID');
    }

    return this.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT set_config('app.tenant_id', ${normalizedTenantId}, true)
      `;
      await transaction.$queryRaw`
        SELECT set_config('app.organization_id', ${normalizedOrganizationId}, true)
      `;
      await transaction.$queryRaw`
        SELECT set_config('app.user_account_id', ${normalizedUserAccountId}, true)
      `;

      return operation(transaction);
    });
  }
}
