import { Injectable } from '@nestjs/common';
import { TenantStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class TenantService {
  constructor(private readonly prisma: PrismaService) {}

  getTenant(tenantId: string) {
    return this.prisma.withTenant(tenantId, (transaction) =>
      transaction.tenant.findUnique({
        where: { id: tenantId },
        select: {
          id: true,
          name: true,
          status: true,
        },
      }),
    );
  }

  listOrganizations(tenantId: string) {
    return this.prisma.withTenant(tenantId, (transaction) =>
      transaction.organization.findMany({
        where: {
          tenantId,
          tenant: { status: TenantStatus.ACTIVE },
        },
        select: {
          id: true,
          tenantId: true,
          name: true,
          type: true,
          status: true,
          timezone: true,
        },
        orderBy: { name: 'asc' },
      }),
    );
  }
}
