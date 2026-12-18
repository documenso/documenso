import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError, AppErrorCode } from '../../errors/app-error';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@documenso/prisma', () => ({
  prisma: {
    user: {
      findFirst: mocks.findFirst,
      create: mocks.create,
    },
  },
}));

const { createAdminUser } = await import('./create-admin-user');

const options = { name: 'Jane Doe', email: 'Jane@Example.com' };
const createdUser = { id: 1, name: 'Jane Doe', email: 'jane@example.com' };

const uniqueConstraintError = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

describe('createAdminUser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the created user', async () => {
    mocks.findFirst.mockResolvedValue(null);
    mocks.create.mockResolvedValue(createdUser);

    await expect(createAdminUser(options)).resolves.toEqual(createdUser);
  });

  it('reports a sequential duplicate as ALREADY_EXISTS', async () => {
    mocks.findFirst.mockResolvedValue(createdUser);

    const error = await createAdminUser(options).catch((err) => err);

    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(AppErrorCode.ALREADY_EXISTS);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('reports a concurrent duplicate that trips the unique constraint as ALREADY_EXISTS', async () => {
    mocks.findFirst.mockResolvedValue(null);
    mocks.create.mockRejectedValue(uniqueConstraintError());

    const error = await createAdminUser(options).catch((err) => err);

    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(AppErrorCode.ALREADY_EXISTS);
  });

  it('rethrows any other failure from the insert unchanged', async () => {
    const failure = new Error('connection reset');
    mocks.findFirst.mockResolvedValue(null);
    mocks.create.mockRejectedValue(failure);

    await expect(createAdminUser(options)).rejects.toBe(failure);
  });
});
