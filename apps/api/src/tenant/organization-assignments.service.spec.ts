import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { OrganizationRole, Prisma, UserAccountStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { AuthRateLimitService } from '../auth/auth-rate-limit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { permissionsForRole } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import {
  ASSIGNMENT_CONFLICT_MESSAGE,
  ASSIGNMENT_TARGET_UNAVAILABLE_MESSAGE,
  LAST_ADMINISTRATOR_MESSAGE,
  OrganizationAssignmentsService,
} from './organization-assignments.service';

const actorId = '11111111-1111-4111-8111-111111111111';
const targetId = '55555555-5555-4555-8555-555555555555';
const assignmentId = '66666666-6666-4666-8666-666666666666';
const context: OrganizationContext = {
  userAccountId: actorId,
  tenantId: '33333333-3333-4333-8333-333333333333',
  organizationId: '22222222-2222-4222-8222-222222222222',
  role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  personId: null,
  permissions: permissionsForRole(OrganizationRole.ORGANIZATION_ADMINISTRATOR),
};

const eligibleTarget = {
  id: targetId,
  status: UserAccountStatus.ACTIVE,
  emailVerifiedAt: new Date(),
  mfaCredential: { enabledAt: new Date() },
};

function createHarness() {
  const transaction = {
    userAccount: { findUnique: vi.fn().mockResolvedValue(eligibleTarget) },
    organizationAssignment: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: assignmentId,
          role: data.role,
          createdAt: new Date('2026-11-30T00:00:00Z'),
          userAccount: { id: data.userAccountId, email: 'target@example.test' },
        }),
      ),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const prisma = {
    withTenantOrganizationAndUserAccount: vi.fn(
      (_t: string, _o: string, _u: string, operation) =>
        operation(transaction as unknown as Prisma.TransactionClient),
    ),
  } as unknown as PrismaService;
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const rateLimit = { assertAllowed: vi.fn().mockResolvedValue(undefined) };
  const service = new OrganizationAssignmentsService(
    prisma,
    audit as unknown as AuditService,
    rateLimit as unknown as AuthRateLimitService,
  );
  return { transaction, prisma, audit, rateLimit, service };
}

describe('OrganizationAssignmentsService.create', () => {
  let h: ReturnType<typeof createHarness>;
  beforeEach(() => {
    h = createHarness();
  });

  const input = (role: OrganizationRole = OrganizationRole.MEMBERSHIP_SECRETARY) => ({
    email: 'target@example.test',
    role,
  });

  it('assigns an eligible account by email in the context organization and audits it atomically', async () => {
    await expect(h.service.create(context, input())).resolves.toEqual({
      id: assignmentId,
      userAccountId: targetId,
      email: 'target@example.test',
      role: OrganizationRole.MEMBERSHIP_SECRETARY,
      createdAt: expect.any(Date),
    });

    expect(h.prisma.withTenantOrganizationAndUserAccount).toHaveBeenCalledWith(
      context.tenantId,
      context.organizationId,
      actorId,
      expect.any(Function),
    );
    expect(h.transaction.userAccount.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: 'target@example.test' } }),
    );
    expect(h.transaction.organizationAssignment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          userAccountId: targetId,
          role: OrganizationRole.MEMBERSHIP_SECRETARY,
        },
      }),
    );
    expect(h.audit.record).toHaveBeenCalledWith(
      {
        eventType: 'organization.assignment.created',
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        actorAccountId: actorId,
        targetType: 'organization_assignment',
        targetId: assignmentId,
        metadata: { targetAccountId: targetId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
      },
      h.transaction,
    );
  });

  it('rate-limits lookups per administrator', async () => {
    await h.service.create(context, input());
    expect(h.rateLimit.assertAllowed).toHaveBeenCalledWith(
      'organization.assignment.create',
      [{ value: actorId, limit: 30 }],
      900,
    );
  });

  it.each([
    OrganizationRole.MEMBER,
    OrganizationRole.TREASURER,
    OrganizationRole.FINANCE_APPROVER,
  ])('refuses to grant %s before any lookup', async (role) => {
    await expect(h.service.create(context, input(role))).rejects.toThrow(
      BadRequestException,
    );
    expect(h.rateLimit.assertAllowed).not.toHaveBeenCalled();
    expect(h.prisma.withTenantOrganizationAndUserAccount).not.toHaveBeenCalled();
  });

  it.each([
    ['no account exists', null],
    ['the account is not active', { ...eligibleTarget, status: UserAccountStatus.SUSPENDED }],
    ['the email is not verified', { ...eligibleTarget, emailVerifiedAt: null }],
  ])('returns the uniform unavailable response when %s', async (_label, target) => {
    h.transaction.userAccount.findUnique.mockResolvedValue(target);

    const attempt = h.service.create(context, input());
    await expect(attempt).rejects.toThrow(UnprocessableEntityException);
    await expect(attempt).rejects.toThrow(ASSIGNMENT_TARGET_UNAVAILABLE_MESSAGE);
    expect(h.transaction.organizationAssignment.create).not.toHaveBeenCalled();
    expect(h.audit.record).not.toHaveBeenCalled();
  });

  it.each([
    OrganizationRole.ORGANIZATION_ADMINISTRATOR,
    OrganizationRole.PASTOR_CHURCH_LEADER,
  ])('requires the target of %s to have MFA, with the same response', async (role) => {
    h.transaction.userAccount.findUnique.mockResolvedValue({
      ...eligibleTarget,
      mfaCredential: null,
    });

    await expect(h.service.create(context, input(role))).rejects.toThrow(
      ASSIGNMENT_TARGET_UNAVAILABLE_MESSAGE,
    );
  });

  it('does not require MFA for non-privileged roles', async () => {
    h.transaction.userAccount.findUnique.mockResolvedValue({
      ...eligibleTarget,
      mfaCredential: null,
    });
    await expect(
      h.service.create(context, input(OrganizationRole.READ_ONLY_AUDITOR)),
    ).resolves.toMatchObject({ role: OrganizationRole.READ_ONLY_AUDITOR });
  });

  it('refuses self-assignment', async () => {
    h.transaction.userAccount.findUnique.mockResolvedValue({ ...eligibleTarget, id: actorId });
    await expect(h.service.create(context, input())).rejects.toThrow(ForbiddenException);
    expect(h.transaction.organizationAssignment.create).not.toHaveBeenCalled();
  });

  it('reports an existing active assignment as a conflict', async () => {
    h.transaction.organizationAssignment.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(h.service.create(context, input())).rejects.toThrow(
      new ConflictException(ASSIGNMENT_CONFLICT_MESSAGE),
    );
    expect(h.audit.record).not.toHaveBeenCalled();
  });
});

describe('OrganizationAssignmentsService.revoke', () => {
  let h: ReturnType<typeof createHarness>;
  beforeEach(() => {
    h = createHarness();
    h.transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: assignmentId,
      userAccountId: targetId,
      role: OrganizationRole.PASTOR_CHURCH_LEADER,
    });
  });

  it('revokes an active assignment in the context organization and audits it', async () => {
    await expect(h.service.revoke(context, assignmentId)).resolves.toEqual({
      id: assignmentId,
      userAccountId: targetId,
      role: OrganizationRole.PASTOR_CHURCH_LEADER,
      revokedAt: expect.any(Date),
    });
    expect(h.transaction.organizationAssignment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: assignmentId,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          revokedAt: null,
        },
      }),
    );
    expect(h.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'organization.assignment.revoked',
        targetId: assignmentId,
        metadata: { targetAccountId: targetId, role: OrganizationRole.PASTOR_CHURCH_LEADER },
      }),
      h.transaction,
    );
  });

  it('returns not found for a missing or other-organization assignment', async () => {
    h.transaction.organizationAssignment.findFirst.mockResolvedValue(null);
    await expect(h.service.revoke(context, assignmentId)).rejects.toThrow(NotFoundException);
    expect(h.transaction.organizationAssignment.updateMany).not.toHaveBeenCalled();
  });

  it('refuses self-revocation', async () => {
    h.transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: assignmentId,
      userAccountId: actorId,
      role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
    });
    await expect(h.service.revoke(context, assignmentId)).rejects.toThrow(ForbiddenException);
    expect(h.transaction.organizationAssignment.updateMany).not.toHaveBeenCalled();
  });

  it('maps the database last-administrator guard to a conflict', async () => {
    h.transaction.organizationAssignment.updateMany.mockRejectedValue(
      new Error(
        'ERROR: The last active organization administrator cannot be revoked.',
      ),
    );
    await expect(h.service.revoke(context, assignmentId)).rejects.toThrow(
      new ConflictException(LAST_ADMINISTRATOR_MESSAGE),
    );
    expect(h.audit.record).not.toHaveBeenCalled();
  });

  it('treats a concurrent revocation as not found and writes no audit event', async () => {
    h.transaction.organizationAssignment.updateMany.mockResolvedValue({ count: 0 });
    await expect(h.service.revoke(context, assignmentId)).rejects.toThrow(NotFoundException);
    expect(h.audit.record).not.toHaveBeenCalled();
  });
});
