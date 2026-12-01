"use client";

import { AnnouncementCreateScreen, AnnouncementDetailScreen } from "./announcements-screens";
import { DuplicateReviewScreen } from "./duplicates-screens";
import { AttendanceRecordScreen, AttendanceSessionScreen } from "./attendance-screens";
import { EventCreateScreen, EventDetailScreen } from "./events-screens";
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
  if (section === "events") return <EventCreateScreen />;
  if (section === "announcements") return <AnnouncementCreateScreen />;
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
  if (section === "events") return <EventDetailScreen eventId={recordId} />;
  if (section === "announcements") return <AnnouncementDetailScreen announcementId={recordId} />;
  if (section === "duplicates") return <DuplicateReviewScreen reviewId={recordId} />;
  return null;
}
