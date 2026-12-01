import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { OrganizationStatus, Prisma, TenantStatus } from '@prisma/client';
import { assertTimeZone } from '../attendance/organization-time';
import { AuditService, ORGANIZATION_AUDIT_EVENT } from '../auth/audit.service';
import { hasPermission, OrganizationContext } from '../authorization/organization-context';
import { PERMISSION } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import { CreateOrganizationUnitDto, UpdateOrganizationProfileDto } from './organization.dto';

export const ORGANIZATION_NOT_AUTHORIZED_MESSAGE = 'This organization action is not authorized for your role.';
export const UNIT_NAME_TAKEN_MESSAGE = 'Another organization of this church already uses that name.';
export const UNIT_PARENT_MESSAGE = 'Branches and congregations are created under an active church.';
export const TIME_ZONE_MESSAGE = 'Choose a time zone such as Africa/Lusaka.';

function databaseRuleError(error: unknown): Error | null {
  const text = error instanceof Error ? error.message : '';
  if (text.includes('already exists in this church')) return new ConflictException(UNIT_NAME_TAKEN_MESSAGE);
  if (text.includes('created under an active church')) return new ConflictException(UNIT_PARENT_MESSAGE);
  if (text.includes('Unknown time zone')) return new BadRequestException(TIME_ZONE_MESSAGE);
  if (/organizations_(contact_email|contact_phone|address|name)_check/.test(text)) {
    return new BadRequestException('Check the organization details and try again.');
  }
  if (text.includes('Only an Organization Administrator') || text.includes('row-level security')) {
    return new ForbiddenException(ORGANIZATION_NOT_AUTHORIZED_MESSAGE);
  }
  return null;
}

/**
 * Organization profile, branches and congregations (DEC-112 to DEC-114).
 * Writes run with the app.organization_action purpose flag; the database
 * independently requires an MFA-enrolled Organization Administrator of the
 * selected organization.
 */
@Injectable()
export class OrganizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Everyone in the organization sees its name; staff see the full profile. */
  async profile(context: OrganizationContext) {
    return this.inContext(context, false, async (transaction) => {
      const organization = await transaction.organization.findFirstOrThrow({
        where: { id: context.organizationId, tenantId: context.tenantId },
        select: {
          id: true,
          name: true,
          type: true,
          status: true,
          timezone: true,
          contactEmail: true,
          contactPhone: true,
          address: true,
        },
      });
      if (!hasPermission(context, PERMISSION.ORGANIZATION_PROFILE_READ)) {
        return { id: organization.id, name: organization.name, canEdit: false };
      }
      return { ...organization, canEdit: hasPermission(context, PERMISSION.ORGANIZATION_UPDATE) };
    });
  }

  async updateProfile(context: OrganizationContext, input: UpdateOrganizationProfileDto) {
    this.require(context, PERMISSION.ORGANIZATION_UPDATE);
    if (input.timezone !== undefined) this.assertTimeZone(input.timezone);
    await this.inContext(context, true, async (transaction) => {
      const current = await transaction.organization.findFirstOrThrow({
        where: { id: context.organizationId, tenantId: context.tenantId },
        select: { name: true, contactEmail: true, contactPhone: true, address: true, timezone: true },
      });
      const data: Prisma.OrganizationUpdateManyMutationInput = {};
      for (const field of ['name', 'contactEmail', 'contactPhone', 'address', 'timezone'] as const) {
        const next = input[field];
        if (next !== undefined && (next ?? null) !== current[field]) {
          (data as Record<string, unknown>)[field] = next;
        }
      }
      const fields = Object.keys(data);
      if (fields.length === 0) throw new BadRequestException('The change does not alter anything.');
      try {
        const updated = await transaction.organization.updateMany({
          where: { id: context.organizationId, tenantId: context.tenantId },
          data,
        });
        if (updated.count !== 1) throw new ForbiddenException(ORGANIZATION_NOT_AUTHORIZED_MESSAGE);
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      await this.audit.record(
        {
          eventType: ORGANIZATION_AUDIT_EVENT.PROFILE_UPDATED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'organization',
          targetId: context.organizationId,
          metadata: {
            fields,
            ...(data.timezone ? { previousTimeZone: current.timezone, timeZone: data.timezone as string } : {}),
          },
        },
        transaction,
      );
    });
    return this.profile(context);
  }

  /** The church's branches and congregations, or a unit's church (DEC-114: names, types and status only). */
  async units(context: OrganizationContext) {
    this.require(context, PERMISSION.ORGANIZATION_PROFILE_READ);
    return this.inContext(context, false, async (transaction) => {
      const relationships = await transaction.organizationRelationship.findMany({
        where: { tenantId: context.tenantId, endedAt: null },
        select: { parentOrganizationId: true, childOrganizationId: true, relationshipType: true },
      });
      const childIds = relationships
        .filter(({ parentOrganizationId }) => parentOrganizationId === context.organizationId)
        .map(({ childOrganizationId }) => childOrganizationId);
      const parentId =
        relationships.find(({ childOrganizationId }) => childOrganizationId === context.organizationId)
          ?.parentOrganizationId ?? null;
      const ids = [...childIds, ...(parentId ? [parentId] : [])];
      const [organizations, assignments, self] = await Promise.all([
        transaction.organization.findMany({
          where: { id: { in: ids }, tenantId: context.tenantId },
          select: { id: true, name: true, type: true, status: true },
        }),
        // The caller's own assignments only (RLS): where they could switch to.
        transaction.organizationAssignment.findMany({
          where: { userAccountId: context.userAccountId, organizationId: { in: ids }, revokedAt: null },
          select: { organizationId: true },
        }),
        transaction.organization.findFirstOrThrow({
          where: { id: context.organizationId, tenantId: context.tenantId },
          select: { type: true, status: true },
        }),
      ]);
      const assigned = new Set(assignments.map(({ organizationId }) => organizationId));
      const describe = (id: string) => {
        const organization = organizations.find((candidate) => candidate.id === id);
        return organization ? { ...organization, youHaveAccess: assigned.has(id) } : null;
      };
      return {
        parent: parentId ? describe(parentId) : null,
        units: childIds
          .map(describe)
          .filter((unit): unit is NonNullable<typeof unit> => unit !== null)
          .sort((left, right) => left.name.localeCompare(right.name)),
        canCreate:
          self.type === 'CHURCH' &&
          self.status === OrganizationStatus.ACTIVE &&
          hasPermission(context, PERMISSION.ORGANIZATION_UNIT_CREATE),
      };
    });
  }

  /** DEC-113: the creating Administrator becomes the unit's first administrator. */
  async createUnit(context: OrganizationContext, input: CreateOrganizationUnitDto) {
    this.require(context, PERMISSION.ORGANIZATION_UNIT_CREATE);
    if (input.timezone !== undefined) this.assertTimeZone(input.timezone);
    const unitId = await this.inContext(context, true, async (transaction) => {
      const church = await transaction.organization.findFirstOrThrow({
        where: { id: context.organizationId, tenantId: context.tenantId },
        select: { timezone: true },
      });
      let id: string;
      try {
        const [row] = await transaction.$queryRaw<Array<{ id: string }>>`
          SELECT "app_create_organization_unit"(
            ${input.name}, ${input.type}::"OrganizationType", ${input.timezone ?? church.timezone}
          ) AS id
        `;
        id = row.id;
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      await this.audit.record(
        {
          eventType: ORGANIZATION_AUDIT_EVENT.UNIT_CREATED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'organization',
          targetId: id,
          metadata: { unitType: input.type, firstAdministratorAccountId: context.userAccountId },
        },
        transaction,
      );
      return id;
    });
    const result = await this.units(context);
    return { ...result, createdId: unitId };
  }

  private assertTimeZone(timeZone: string) {
    try {
      assertTimeZone(timeZone);
    } catch {
      throw new BadRequestException(TIME_ZONE_MESSAGE);
    }
  }

  private require(context: OrganizationContext, permission: (typeof PERMISSION)[keyof typeof PERMISSION]) {
    if (!hasPermission(context, permission)) throw new ForbiddenException(ORGANIZATION_NOT_AUTHORIZED_MESSAGE);
  }

  private inContext<T>(
    context: OrganizationContext,
    write: boolean,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        const active = await transaction.organization.findFirst({
          where: {
            id: context.organizationId,
            tenantId: context.tenantId,
            status: OrganizationStatus.ACTIVE,
            tenant: { status: TenantStatus.ACTIVE },
          },
          select: { id: true },
        });
        if (!active) throw new ForbiddenException(ORGANIZATION_NOT_AUTHORIZED_MESSAGE);
        if (write) await transaction.$queryRaw`SELECT set_config('app.organization_action', 'true', true)`;
        return operation(transaction);
      },
    );
  }
}
