import { Injectable } from '@nestjs/common';

export type TenantSummary = {
  id: string;
  name: string;
  slug: string;
  status: string;
  organizationId: string;
};

@Injectable()
export class TenantService {
  private readonly tenants: TenantSummary[] = [
    {
      id: 'tenant-001',
      name: 'Grace Fellowship',
      slug: 'grace-fellowship',
      status: 'active',
      organizationId: 'org-001',
    },
    {
      id: 'tenant-002',
      name: 'Zambia City Church',
      slug: 'zambia-city-church',
      status: 'active',
      organizationId: 'org-001',
    },
    {
      id: 'tenant-003',
      name: 'Mapalo Outreach',
      slug: 'mapalo-outreach',
      status: 'pending',
      organizationId: 'org-002',
    },
  ];

  listTenants(organizationId?: string) {
    if (!organizationId) {
      return this.tenants;
    }

    return this.tenants.filter((tenant) => tenant.organizationId === organizationId);
  }

  getTenant(tenantId: string): TenantSummary | undefined {
    return this.tenants.find((entry) => entry.id === tenantId);
  }
}
