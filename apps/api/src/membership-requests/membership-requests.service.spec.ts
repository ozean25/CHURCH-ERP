import {
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  MembershipStatus,
  OrganizationRole,
  Prisma,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { PrismaService } from '../database/prisma.service';
import { OrganizationContext } from '../authorization/organization-context';
import { permissionsForRole } from '../authorization/permissions';
import { MembershipRequestsService } from './membership-requests.service';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';
const tenantId = '33333333-3333-4333-8333-333333333333';
const requestId = '44444444-4444-4444-8444-444444444444';
const personId = '55555555-5555-4555-8555-555555555555';

const secretaryContext: OrganizationContext = {
  userAccountId,
  tenantId,
  organizationId,
  role: OrganizationRole.MEMBERSHIP_SECRETARY,
  personId: null,
  permissions: permissionsForRole(OrganizationRole.MEMBERSHIP_SECRETARY),
};

function createHarness() {
  const transaction = {
    $queryRaw: vi.fn(),
    userAccount: { findFirst: vi.fn() },
    organization: { findFirst: vi.fn(), findMany: vi.fn() },
    organizationAssignment: { findFirst: vi.fn() },
    accountPersonLink: { findFirst: vi.fn(), create: vi.fn() },
    person: { create: vi.fn() },
    membership: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      findFirstOrThrow: vi.fn(),
    },
    membershipHistory: { create: vi.fn().mockResolvedValue({ id: 'history-id' }) },
  };
  const prisma = {
    $queryRaw: vi.fn(),
    withUserAccount: vi.fn(
      async <T>(
        _userAccountId: string,
        operation: (client: Prisma.TransactionClient) => Promise<T>,
      ) => operation(transaction as unknown as Prisma.TransactionClient),
    ),
    withTenantOrganizationAndUserAccount: vi.fn(
      async <T>(
        _tenantId: string,
        _organizationId: string,
        _userAccountId: string,
        operation: (client: Prisma.TransactionClient) => Promise<T>,
      ) => operation(transaction as unknown as Prisma.TransactionClient),
    ),
  } as unknown as PrismaService;
  const audit = { record: vi.fn() } as unknown as AuditService;

  return {
    service: new MembershipRequestsService(prisma, audit),
    prisma,
    transaction,
    audit,
  };
}

describe('MembershipRequestsService', () => {
  it('reuses the requester linked to a person in the same tenant', async () => {
    const { service, prisma, transaction, audit } = createHarness();
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { organization_id: organizationId, tenant_id: tenantId },
    ]);
    transaction.userAccount.findFirst.mockResolvedValue({ id: userAccountId });
    transaction.organization.findFirst.mockResolvedValue({ id: organizationId });
    transaction.accountPersonLink.findFirst.mockResolvedValue({
      personId,
      tenantId,
    });
    transaction.membership.findFirst.mockResolvedValue(null);
    transaction.membership.create.mockResolvedValue({
      id: requestId,
      tenantId,
      organizationId,
      requestedByAccountId: userAccountId,
      status: MembershipStatus.PENDING_VERIFICATION,
      createdAt: new Date('2026-11-08T10:00:00.000Z'),
      joinedAt: null,
      person: {
        id: personId,
        givenName: 'Amina',
        middleName: null,
        familyName: 'Banda',
      },
    });

    await expect(
      service.createRequest(userAccountId, {
        organizationId,
        givenName: 'Ignored',
      }),
    ).resolves.toMatchObject({
      id: requestId,
      status: MembershipStatus.PENDING_VERIFICATION,
      person: { displayName: 'Amina Banda' },
    });

    expect(transaction.person.create).not.toHaveBeenCalled();
    expect(transaction.accountPersonLink.create).not.toHaveBeenCalled();
    expect(transaction.membership.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          personId,
          requestedByAccountId: userAccountId,
          status: MembershipStatus.PENDING_VERIFICATION,
        }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        targetId: requestId,
        eventType: 'membership.request.submitted',
      }),
      expect.anything(),
    );
  });

  it('denies a self-service request when the requester is linked in another tenant', async () => {
    const { service, prisma, transaction } = createHarness();
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { organization_id: organizationId, tenant_id: tenantId },
    ]);
    transaction.userAccount.findFirst.mockResolvedValue({ id: userAccountId });
    transaction.organization.findFirst.mockResolvedValue({ id: organizationId });
    transaction.accountPersonLink.findFirst.mockResolvedValue({
      personId,
      tenantId: '66666666-6666-4666-8666-666666666666',
    });

    await expect(
      service.createRequest(userAccountId, {
        organizationId,
        givenName: 'Amina',
      }),
    ).rejects.toThrow(ForbiddenException);

    expect(transaction.membership.create).not.toHaveBeenCalled();
    expect(transaction.person.create).not.toHaveBeenCalled();
  });

  it('rejects duplicate requests for an existing membership record', async () => {
    const { service, prisma, transaction } = createHarness();
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { organization_id: organizationId, tenant_id: tenantId },
    ]);
    transaction.userAccount.findFirst.mockResolvedValue({ id: userAccountId });
    transaction.organization.findFirst.mockResolvedValue({ id: organizationId });
    transaction.accountPersonLink.findFirst.mockResolvedValue({
      personId,
      tenantId,
    });
    transaction.membership.findFirst.mockResolvedValue({ id: requestId });

    await expect(
      service.createRequest(userAccountId, {
        organizationId,
        givenName: 'Amina',
      }),
    ).rejects.toThrow(ConflictException);

    expect(transaction.membership.create).not.toHaveBeenCalled();
  });

  it('returns a request detail only through its requester account context', async () => {
    const { service, prisma, transaction } = createHarness();
    transaction.membership.findFirst.mockResolvedValue({
      id: requestId,
      tenantId,
      organizationId,
      requestedByAccountId: userAccountId,
      status: MembershipStatus.PENDING_VERIFICATION,
      createdAt: new Date('2026-11-08T10:00:00.000Z'),
      joinedAt: null,
      person: {
        id: personId,
        givenName: 'Amina',
        middleName: null,
        familyName: 'Banda',
      },
    });
    transaction.organization.findFirst.mockResolvedValue({
      name: 'Central Church',
    });

    await expect(
      service.getMyRequest(userAccountId, requestId),
    ).resolves.toMatchObject({
      id: requestId,
      organizationName: 'Central Church',
      status: MembershipStatus.PENDING_VERIFICATION,
      person: { displayName: 'Amina Banda' },
    });

    expect(prisma.withUserAccount).toHaveBeenCalledWith(
      userAccountId,
      expect.any(Function),
    );
    expect(transaction.membership.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: requestId, requestedByAccountId: userAccountId },
      }),
    );
  });

  it('blocks a reviewer from deciding their own request', async () => {
    const { service, transaction, audit } = createHarness();
    transaction.organization.findFirst.mockResolvedValue({ id: organizationId });
    transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });
    transaction.membership.findFirst.mockResolvedValue({
      id: requestId,
      tenantId,
      organizationId,
      requestedByAccountId: userAccountId,
      personId,
      status: MembershipStatus.PENDING_APPROVAL,
      createdAt: new Date('2026-11-08T10:00:00.000Z'),
      joinedAt: null,
      person: {
        id: personId,
        givenName: 'Amina',
        middleName: null,
        familyName: 'Banda',
      },
    });

    await expect(
      service.approveRequest(secretaryContext, requestId),
    ).rejects.toThrow(ForbiddenException);

    expect(transaction.membership.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('blocks a secretary from deciding a member they added (DEC-087)', async () => {
    const { service, transaction, audit } = createHarness();
    transaction.organization.findFirst.mockResolvedValue({ id: organizationId });
    transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });
    transaction.membership.findFirst.mockResolvedValue({
      id: requestId,
      tenantId,
      organizationId,
      requestedByAccountId: null,
      createdByAccountId: userAccountId,
      personId,
      status: MembershipStatus.PENDING_APPROVAL,
      createdAt: new Date('2026-11-08T10:00:00.000Z'),
      joinedAt: new Date('2019-03-10T00:00:00.000Z'),
      person: { id: personId, givenName: 'Amina', middleName: null, familyName: 'Banda' },
    });

    for (const decide of [
      () => service.approveRequest(secretaryContext, requestId),
      () => service.rejectRequest(secretaryContext, requestId),
    ]) {
      await expect(decide()).rejects.toThrow(ForbiddenException);
    }
    expect(transaction.membership.updateMany).not.toHaveBeenCalled();
    expect(transaction.membershipHistory.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('moves a verified request into the approval state and audits it', async () => {
    const { service, transaction, audit } = createHarness();
    transaction.organization.findFirst.mockResolvedValue({ id: organizationId });
    transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });
    transaction.membership.findFirst.mockResolvedValue({
      id: requestId,
      tenantId,
      organizationId,
      requestedByAccountId: '77777777-7777-4777-8777-777777777777',
      personId,
      status: MembershipStatus.PENDING_VERIFICATION,
      createdAt: new Date('2026-11-08T10:00:00.000Z'),
      joinedAt: null,
      person: {
        id: personId,
        givenName: 'Amina',
        middleName: null,
        familyName: 'Banda',
      },
    });
    transaction.membership.updateMany.mockResolvedValue({ count: 1 });
    transaction.membership.findFirstOrThrow.mockResolvedValue({
      id: requestId,
      tenantId,
      organizationId,
      requestedByAccountId: '77777777-7777-4777-8777-777777777777',
      status: MembershipStatus.PENDING_APPROVAL,
      createdAt: new Date('2026-11-08T10:00:00.000Z'),
      joinedAt: null,
      person: {
        id: personId,
        givenName: 'Amina',
        middleName: null,
        familyName: 'Banda',
      },
    });

    await expect(
      service.verifyRequest(secretaryContext, requestId),
    ).resolves.toMatchObject({
      status: MembershipStatus.PENDING_APPROVAL,
      source: 'SELF_SERVICE',
    });

    // The decision is kept in membership history, without a reason.
    expect(transaction.membershipHistory.create).toHaveBeenCalledWith({
      data: {
        tenantId,
        organizationId,
        membershipId: requestId,
        event: 'STATUS_CHANGED',
        fromStatus: MembershipStatus.PENDING_VERIFICATION,
        toStatus: MembershipStatus.PENDING_APPROVAL,
        actorAccountId: secretaryContext.userAccountId,
      },
      select: { id: true },
    });

    expect(transaction.membership.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: MembershipStatus.PENDING_VERIFICATION,
        }),
        data: { status: MembershipStatus.PENDING_APPROVAL },
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'membership.request.verified',
        metadata: {
          fromStatus: MembershipStatus.PENDING_VERIFICATION,
          toStatus: MembershipStatus.PENDING_APPROVAL,
        },
      }),
      expect.anything(),
    );
  });

  it('does not audit an approval when the request changed concurrently', async () => {
    const { service, transaction, audit } = createHarness();
    transaction.organization.findFirst.mockResolvedValue({ id: organizationId });
    transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });
    transaction.membership.findFirst
      .mockResolvedValueOnce({
        id: requestId,
        tenantId,
        organizationId,
        requestedByAccountId: '77777777-7777-4777-8777-777777777777',
        personId,
        status: MembershipStatus.PENDING_APPROVAL,
        createdAt: new Date('2026-11-08T10:00:00.000Z'),
        joinedAt: null,
        person: {
          id: personId,
          givenName: 'Amina',
          middleName: null,
          familyName: 'Banda',
        },
      })
      .mockResolvedValueOnce(null);
    transaction.membership.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.approveRequest(secretaryContext, requestId),
    ).rejects.toThrow(ConflictException);

    expect(transaction.membership.updateMany).toHaveBeenCalledOnce();
    expect(audit.record).not.toHaveBeenCalled();
  });
});
