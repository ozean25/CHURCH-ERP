import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MembershipStatus,
  OrganizationRole,
  OrganizationStatus,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  DEFAULT_MEMBER_PAGE_SIZE,
  ListMembersQueryDto,
  MAX_MEMBER_PAGE_SIZE,
} from './members.dto';
import {
  hasPermission,
  OrganizationContext,
} from '../authorization/organization-context';
import { PERMISSION } from '../authorization/permissions';

const ACCESS_DENIED_MESSAGE = 'Membership access is not authorized.';

type MemberSummaryRecord = {
  id: string;
  membershipNumber: string | null;
  status: MembershipStatus;
  joinedAt: Date | null;
  person: {
    id: string;
    givenName: string;
    middleName: string | null;
    familyName: string | null;
  };
};

function toMemberSummary(record: MemberSummaryRecord) {
  const { person } = record;
  const displayName = [person.givenName, person.middleName, person.familyName]
    .filter((name): name is string => Boolean(name?.trim()))
    .join(' ');

  return {
    id: record.id,
    membershipNumber: record.membershipNumber,
    status: record.status,
    joinedAt: record.joinedAt,
    person: {
      id: person.id,
      givenName: person.givenName,
      middleName: person.middleName,
      familyName: person.familyName,
      displayName,
    },
  };
}

@Injectable()
export class MembersService {
  constructor(private readonly prisma: PrismaService) {}

  async listMembers(context: OrganizationContext, query: ListMembersQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_MEMBER_PAGE_SIZE;
    if (
      page < 1 ||
      pageSize < 1 ||
      !Number.isSafeInteger((page - 1) * pageSize) ||
      pageSize > MAX_MEMBER_PAGE_SIZE
    ) {
      throw new BadRequestException('Member directory pagination is invalid.');
    }

    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertCurrentAccess(transaction, context);

        const where = this.buildWhere(context, query);
        const [records, total] = await Promise.all([
          transaction.membership.findMany({
            where,
            select: {
              id: true,
              membershipNumber: true,
              status: true,
              joinedAt: true,
              person: {
                select: {
                  id: true,
                  givenName: true,
                  middleName: true,
                  familyName: true,
                },
              },
            },
            orderBy: [
              { person: { familyName: 'asc' } },
              { person: { givenName: 'asc' } },
              { id: 'asc' },
            ],
            skip: (page - 1) * pageSize,
            take: pageSize,
          }),
          transaction.membership.count({ where }),
        ]);

        return {
          items: records.map(toMemberSummary),
          page,
          pageSize,
          total,
        };
      },
    );
  }

  async getMember(context: OrganizationContext, memberId: string) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertCurrentAccess(transaction, context);

        const record = await transaction.membership.findFirst({
          where: {
            id: memberId,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            ...(context.personId ? { personId: context.personId } : {}),
            ...(context.role === OrganizationRole.MEMBER
              ? { status: { not: MembershipStatus.REJECTED } }
              : {}),
          },
          select: {
            id: true,
            membershipNumber: true,
            status: true,
            joinedAt: true,
            endedAt: true,
            person: {
              select: {
                id: true,
                givenName: true,
                middleName: true,
                familyName: true,
              },
            },
          },
        });

        if (!record) {
          throw new NotFoundException('Member was not found.');
        }

        return {
          ...toMemberSummary(record),
          endedAt: record.endedAt,
        };
      },
    );
  }

  private buildWhere(
    context: OrganizationContext,
    query: ListMembersQueryDto,
  ): Prisma.MembershipWhereInput {
    const where: Prisma.MembershipWhereInput = {
      tenantId: context.tenantId,
      organizationId: context.organizationId,
      ...(context.personId ? { personId: context.personId } : {}),
      // Merged records (DEC-123) are listed only when asked for by status.
      ...(query.status ? { status: query.status } : { status: { not: MembershipStatus.MERGED } }),
    };
    const terms = query.q?.trim().split(/\s+/).filter(Boolean) ?? [];
    const additionalFilters: Prisma.MembershipWhereInput[] = [];

    if (context.role === OrganizationRole.MEMBER) {
      additionalFilters.push({
        status: { not: MembershipStatus.REJECTED },
      });
    }

    if (terms.length > 0) {
      additionalFilters.push(...terms.map(
        (term): Prisma.MembershipWhereInput => ({
        OR: [
          { membershipNumber: { contains: term, mode: 'insensitive' } },
          {
            person: {
              is: {
                givenName: { contains: term, mode: 'insensitive' },
              },
            },
          },
          {
            person: {
              is: {
                middleName: { contains: term, mode: 'insensitive' },
              },
            },
          },
          {
            person: {
              is: {
                familyName: { contains: term, mode: 'insensitive' },
              },
            },
          },
        ],
        }),
      ));
    }

    if (additionalFilters.length > 0) {
      where.AND = additionalFilters;
    }

    return where;
  }

  private async assertCurrentAccess(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
  ): Promise<void> {
    const organization = await transaction.organization.findFirst({
      where: {
        id: context.organizationId,
        tenantId: context.tenantId,
        status: OrganizationStatus.ACTIVE,
        tenant: { status: TenantStatus.ACTIVE },
      },
      select: { id: true },
    });

    if (!organization) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (context.role === OrganizationRole.MEMBER) {
      if (!context.personId) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }

      const [personLink, membership] = await Promise.all([
        transaction.accountPersonLink.findFirst({
          where: {
            userAccountId: context.userAccountId,
            tenantId: context.tenantId,
            personId: context.personId,
          },
          select: { id: true },
        }),
        transaction.membership.findFirst({
          where: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            personId: context.personId,
            status: { not: MembershipStatus.REJECTED },
          },
          select: { id: true },
        }),
      ]);

      if (!personLink || !membership) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }
      return;
    }

    if (!hasPermission(context, PERMISSION.MEMBER_READ)) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const assignment =
      await transaction.organizationAssignment.findFirst({
        where: {
          userAccountId: context.userAccountId,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          revokedAt: null,
          role: context.role,
        },
        select: { id: true },
      });

    if (!assignment) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }
}
