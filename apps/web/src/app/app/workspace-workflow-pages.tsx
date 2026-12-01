"use client";

import { AttendanceRecordScreen, AttendanceSessionScreen } from "./attendance-screens";
import { MemberCreateScreen } from "./member-create-screen";
import { MemberRecordScreen } from "./member-record-screen";
import { MinistryCreateScreen, MinistryDetailScreen } from "./ministries-screens";
import {
  MembershipRequestFormScreen,
  MembershipRequestRecordScreen,
} from "./membership-request-screens";
import {
  MembershipTransferFormScreen,
  MembershipTransferRecordScreen,
} from "./membership-transfer-screens";

export function WorkspaceFormScreen({ section }: { section: string }) {
  if (section === "attendance") return <AttendanceRecordScreen />;
  if (section === "members") return <MemberCreateScreen />;
  if (section === "requests") return <MembershipRequestFormScreen />;
  if (section === "transfers") return <MembershipTransferFormScreen />;
  if (section === "ministries") return <MinistryCreateScreen />;
  return null;
}

export function WorkspaceRecordScreen({
  section,
  recordId,
}: {
  section: string;
  recordId: string;
}) {
  if (section === "attendance") return <AttendanceSessionScreen sessionId={recordId} />;
  if (section === "members") return <MemberRecordScreen memberId={recordId} />;
  if (section === "requests") return <MembershipRequestRecordScreen requestId={recordId} />;
  if (section === "transfers") return <MembershipTransferRecordScreen transferId={recordId} />;
  if (section === "ministries") return <MinistryDetailScreen ministryId={recordId} />;
  return null;
}
