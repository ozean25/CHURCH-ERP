import { AuthenticatedRequest } from '../auth/session-auth.guard';
import { MemberReadContext } from './member-authorization.service';

export type MemberReadRequest = AuthenticatedRequest & {
  memberReadContext?: MemberReadContext;
};
