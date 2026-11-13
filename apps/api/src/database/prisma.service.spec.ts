import { afterAll, describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { vi } from 'vitest';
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

  it('sets tenant context inside the transaction before running the operation', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const transaction = {
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const transactionSpy = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation(async (operation) => operation(transaction));
    const rootQuerySpy = vi.spyOn(prisma, '$queryRaw');
    const operation = vi.fn().mockResolvedValue('result');

    await expect(
      prisma.withTenant(
        '11111111-1111-4111-8111-111111111111',
        operation,
      ),
    ).resolves.toBe('result');

    expect(transactionSpy).toHaveBeenCalledOnce();
    expect(queryRaw).toHaveBeenCalledOnce();
    expect(operation).toHaveBeenCalledWith(transaction);
    expect(rootQuerySpy).not.toHaveBeenCalled();

    transactionSpy.mockRestore();
    rootQuerySpy.mockRestore();
  });

  it('rejects malformed user account context before opening a transaction', async () => {
    const transactionSpy = vi.spyOn(prisma, '$transaction');

    await expect(
      prisma.withUserAccount('not-a-uuid', async () => 'should not execute'),
    ).rejects.toThrow('User account context must be a UUID');

    expect(transactionSpy).not.toHaveBeenCalled();
    transactionSpy.mockRestore();
  });

  it('sets both tenant and authenticated account context transaction-locally', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const transaction = {
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const transactionSpy = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation(async (operation) => operation(transaction));
    const operation = vi.fn().mockResolvedValue('authorized result');

    await expect(
      prisma.withTenantAndUserAccount(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        operation,
      ),
    ).resolves.toBe('authorized result');

    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(operation).toHaveBeenCalledWith(transaction);
    transactionSpy.mockRestore();
  });

  it('sets tenant, organization, and account context transaction-locally', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const transaction = {
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const transactionSpy = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation(async (operation) => operation(transaction));
    const operation = vi.fn().mockResolvedValue('authorized result');

    await expect(
      prisma.withTenantOrganizationAndUserAccount(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        '33333333-3333-4333-8333-333333333333',
        operation,
      ),
    ).resolves.toBe('authorized result');

    expect(queryRaw).toHaveBeenCalledTimes(3);
    expect(operation).toHaveBeenCalledWith(transaction);
    transactionSpy.mockRestore();
  });

  it('rejects malformed organization context before opening a transaction', async () => {
    const transactionSpy = vi.spyOn(prisma, '$transaction');

    await expect(
      prisma.withTenantOrganizationAndUserAccount(
        '11111111-1111-4111-8111-111111111111',
        'not-a-uuid',
        '33333333-3333-4333-8333-333333333333',
        async () => 'should not execute',
      ),
    ).rejects.toThrow('Organization context must be a UUID');

    expect(transactionSpy).not.toHaveBeenCalled();
    transactionSpy.mockRestore();
  });
});
