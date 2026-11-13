import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  TENANT_UUID_PATTERN,
} from '../tenant/tenant-context';
import { MemberAuthorizationService } from './member-authorization.service';
import { MemberReadRequest } from './member-read-context';

@Injectable()
export class MemberAccessGuard implements CanActivate {
  constructor(private readonly authorization: MemberAuthorizationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<MemberReadRequest>();
    const userAccountId = request.authenticatedSession?.userAccountId;
    const organizationId = request.headers['x-organization-id'];

    if (!userAccountId) {
      throw new UnauthorizedException('Authentication required.');
    }
    if (
      typeof organizationId !== 'string' ||
      !TENANT_UUID_PATTERN.test(organizationId.trim())
    ) {
      throw new UnauthorizedException(
        'An authorized organization context is required.',
      );
    }

    request.memberReadContext = await this.authorization.resolveReadContext(
      userAccountId,
      organizationId.trim(),
    );
    return true;
  }
}
