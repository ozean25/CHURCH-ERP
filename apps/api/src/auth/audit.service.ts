import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export const AUTH_AUDIT_EVENT = {
  LOGIN_FAILED: 'authentication.login.failed',
  LOGIN_SUCCEEDED: 'authentication.login.succeeded',
  LOGOUT_SUCCEEDED: 'authentication.logout.succeeded',
  EMAIL_CHANGE_COMPLETED: 'authentication.email_change.completed',
  EMAIL_CHANGE_FAILED: 'authentication.email_change.failed',
  PASSWORD_RECOVERY_COMPLETED: 'authentication.password_recovery.completed',
  PASSWORD_CHANGED: 'authentication.password.changed',
  MFA_DISABLED: 'authentication.mfa.disabled',
  MFA_RECOVERY_CODES_REGENERATED: 'authentication.mfa.recovery_codes_regenerated',
  SESSION_REVOKED: 'authentication.session.revoked',
  MFA_ENROLLMENT_STARTED: 'authentication.mfa.enrollment_started',
  MFA_ENROLLMENT_COMPLETED: 'authentication.mfa.enrollment_completed',
  MFA_ENROLLMENT_FAILED: 'authentication.mfa.enrollment_failed',
  MFA_LOGIN_FAILED: 'authentication.mfa.login_failed',
  MFA_RECOVERY_CODE_USED: 'authentication.mfa.recovery_code_used',
  REGISTRATION_COMPLETED: 'authentication.registration.completed',
} as const;

export const MEMBERSHIP_AUDIT_EVENT = {
  REQUEST_SUBMITTED: 'membership.request.submitted',
  REQUEST_VERIFIED: 'membership.request.verified',
  REQUEST_APPROVED: 'membership.request.approved',
  REQUEST_REJECTED: 'membership.request.rejected',
} as const;

export const MEMBERSHIP_TRANSFER_AUDIT_EVENT = {
  INITIATED: 'membership.transfer.initiated',
  SOURCE_APPROVED: 'membership.transfer.source_approved',
  SOURCE_REJECTED: 'membership.transfer.source_rejected',
  RECEIVING_ACCEPTED: 'membership.transfer.receiving_accepted',
  RECEIVING_REJECTED: 'membership.transfer.receiving_rejected',
  COMPLETED: 'membership.transfer.completed',
} as const;

export const MEMBER_RECORD_AUDIT_EVENT = {
  CREATED: 'membership.record.created',
  CORRECTED: 'membership.record.corrected',
  STATUS_CHANGED: 'membership.status.changed',
} as const;

/** Attendance audit metadata holds counts, never member identities (DEC-093). */
export const ATTENDANCE_AUDIT_EVENT = {
  RECORDED: 'attendance.session.recorded',
  CORRECTED: 'attendance.session.corrected',
  MEMBERS_UPDATED: 'attendance.members.updated',
} as const;

/**
 * Ministry audit events (DEC-104). Targets are row ids; metadata never holds
 * a participant's name (DEC-103).
 */
export const MINISTRY_AUDIT_EVENT = {
  CREATED: 'ministry.created',
  UPDATED: 'ministry.updated',
  ARCHIVED: 'ministry.archived',
  LEADER_ADDED: 'ministry.leader.added',
  LEADER_REMOVED: 'ministry.leader.removed',
  PARTICIPANT_ADDED: 'ministry.participant.added',
  PARTICIPANT_REMOVED: 'ministry.participant.removed',
} as const;

/** Event (calendar) audit events (DEC-109). */
export const EVENT_AUDIT_EVENT = {
  CREATED: 'event.created',
  UPDATED: 'event.updated',
  PUBLISHED: 'event.published',
  CANCELLED: 'event.cancelled',
} as const;

/** Announcements (DEC-116). */
export const ANNOUNCEMENT_AUDIT_EVENT = {
  CREATED: 'announcement.created',
  UPDATED: 'announcement.updated',
  PUBLISHED: 'announcement.published',
  WITHDRAWN: 'announcement.withdrawn',
} as const;

/** Duplicate review (DEC-121 to DEC-123). Metadata holds ids and counts, never names. */
export const DUPLICATE_AUDIT_EVENT = {
  FLAGGED: 'duplicate.flagged',
  SCANNED: 'duplicate.scanned',
  NOT_SAME: 'duplicate.not_same',
  MERGE_PROPOSED: 'duplicate.merge_proposed',
  MERGE_DECLINED: 'duplicate.merge_declined',
  MERGED: 'duplicate.merged',
} as const;

/** Organization management (DEC-112, DEC-113). */
export const ORGANIZATION_AUDIT_EVENT = {
  PROFILE_UPDATED: 'organization.profile.updated',
  UNIT_CREATED: 'organization.unit.created',
} as const;

export const ORGANIZATION_ASSIGNMENT_AUDIT_EVENT = {
  CREATED: 'organization.assignment.created',
  REVOKED: 'organization.assignment.revoked',
} as const;

export type AuthAuditEvent =
  (typeof AUTH_AUDIT_EVENT)[keyof typeof AUTH_AUDIT_EVENT];
export type MembershipAuditEvent =
  (typeof MEMBERSHIP_AUDIT_EVENT)[keyof typeof MEMBERSHIP_AUDIT_EVENT];
export type MembershipTransferAuditEvent =
  (typeof MEMBERSHIP_TRANSFER_AUDIT_EVENT)[keyof typeof MEMBERSHIP_TRANSFER_AUDIT_EVENT];
export type MemberRecordAuditEvent =
  (typeof MEMBER_RECORD_AUDIT_EVENT)[keyof typeof MEMBER_RECORD_AUDIT_EVENT];
export type AttendanceAuditEvent =
  (typeof ATTENDANCE_AUDIT_EVENT)[keyof typeof ATTENDANCE_AUDIT_EVENT];
export type MinistryAuditEvent =
  (typeof MINISTRY_AUDIT_EVENT)[keyof typeof MINISTRY_AUDIT_EVENT];
export type EventAuditEvent =
  (typeof EVENT_AUDIT_EVENT)[keyof typeof EVENT_AUDIT_EVENT];
export type AnnouncementAuditEvent =
  (typeof ANNOUNCEMENT_AUDIT_EVENT)[keyof typeof ANNOUNCEMENT_AUDIT_EVENT];
export type DuplicateAuditEvent = (typeof DUPLICATE_AUDIT_EVENT)[keyof typeof DUPLICATE_AUDIT_EVENT];
export type OrganizationAuditEvent =
  (typeof ORGANIZATION_AUDIT_EVENT)[keyof typeof ORGANIZATION_AUDIT_EVENT];
export type OrganizationAssignmentAuditEvent =
  (typeof ORGANIZATION_ASSIGNMENT_AUDIT_EVENT)[keyof typeof ORGANIZATION_ASSIGNMENT_AUDIT_EVENT];

export type AuditEventInput = {
  eventType:
    | AuthAuditEvent
    | MembershipAuditEvent
    | MembershipTransferAuditEvent
    | OrganizationAssignmentAuditEvent
    | MemberRecordAuditEvent
    | AttendanceAuditEvent
    | MinistryAuditEvent
    | EventAuditEvent
    | OrganizationAuditEvent
    | AnnouncementAuditEvent
    | DuplicateAuditEvent;
  tenantId?: string | null;
  organizationId?: string | null;
  actorAccountId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  correlationId?: string | null;
  metadata?: Prisma.InputJsonValue;
};

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    event: AuditEventInput,
    transaction?: Prisma.TransactionClient,
  ): Promise<void> {
    const writer = transaction ?? this.prisma;
    // createMany: a plain INSERT. The application may append audit events but
    // not read them back (no SELECT, so no INSERT ... RETURNING).
    await writer.auditEvent.createMany({
      data: {
        eventType: event.eventType,
        tenantId: event.tenantId ?? null,
        organizationId: event.organizationId ?? null,
        actorAccountId: event.actorAccountId ?? null,
        targetType: event.targetType ?? null,
        targetId: event.targetId ?? null,
        correlationId: event.correlationId ?? null,
        ...(event.metadata ? { metadata: event.metadata } : {}),
      },
    });
  }
}
