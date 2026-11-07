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

    try {
      return await this.$transaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT set_config('app.tenant_id', ${normalizedTenantId}, true)
        `;

        return operation(transaction);
      });
    } finally {
      await this.$queryRaw`
        SELECT set_config('app.tenant_id', '', true)
      `;
    }
  }
}
