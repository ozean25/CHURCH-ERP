import { afterAll, describe, expect, it } from 'vitest';
import { PrismaService } from './prisma.service';

const prisma = new PrismaService();

afterAll(async () => {
  await prisma.$disconnect();
});

describe('PrismaService tenant context', () => {
  it('rejects malformed tenant IDs before opening a database transaction', async () => {
    await expect(
      prisma.withTenant('not-a-uuid', async () => 'should not execute'),
    ).rejects.toThrow('Tenant context must be a UUID');
  });
});
