import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError, AppErrorCode } from '../../errors/app-error';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  createPersonalOrganisation: vi.fn(),
}));

vi.mock('@documenso/prisma', () => ({
  prisma: {
    user: {
      findFirst: mocks.findFirst,
      create: mocks.create,
    },
  },
}));

vi.mock('@node-rs/bcrypt', () => ({
  hash: async () => 'hashed-password',
}));

vi.mock('../../constants/auth', () => ({
  SALT_ROUNDS: 10,
}));

vi.mock('../organisation/create-organisation', () => ({
  createPersonalOrganisation: mocks.createPersonalOrganisation,
}));

const { createUser } = await import('./create-user');

const options = { name: 'Jane Doe', email: 'Jane@Example.com', password: 'secret' };
const createdUser = { id: 1, name: 'Jane Doe', email: 'jane@example.com' };

const uniqueConstraintError = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

describe('createUser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createPersonalOrganisation.mockResolvedValue(undefined);
  });

  it('returns the created user and runs the create-user hook', async () => {
    mocks.findFirst.mockResolvedValue(null);
    mocks.create.mockResolvedValue(createdUser);

    await expect(createUser(options)).resolves.toEqual(createdUser);
    expect(mocks.create).toHaveBeenCalledWith({
      data: { name: 'Jane Doe', email: 'jane@example.com', password: 'hashed-password', signature: undefined },
    });
    expect(mocks.createPersonalOrganisation).toHaveBeenCalledWith({ userId: 1 });
  });

  it('reports a sequential duplicate sign-up as ALREADY_EXISTS', async () => {
    mocks.findFirst.mockResolvedValue(createdUser);

    const error = await createUser(options).catch((err) => err);

    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(AppErrorCode.ALREADY_EXISTS);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('reports a concurrent duplicate sign-up that trips the unique constraint as ALREADY_EXISTS', async () => {
    mocks.findFirst.mockResolvedValue(null);
    mocks.create.mockRejectedValue(uniqueConstraintError());

    const error = await createUser(options).catch((err) => err);

    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(AppErrorCode.ALREADY_EXISTS);
  });

  it('rethrows any other failure from the insert unchanged', async () => {
    const failure = new Error('connection reset');
    mocks.findFirst.mockResolvedValue(null);
    mocks.create.mockRejectedValue(failure);

    await expect(createUser(options)).rejects.toBe(failure);
  });
});
