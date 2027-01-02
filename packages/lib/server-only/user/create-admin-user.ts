import { prisma } from '@documenso/prisma';
import { Prisma } from '@prisma/client';
import { AppError, AppErrorCode } from '../../errors/app-error';

export interface CreateAdminUserOptions {
  name: string;
  email: string;
}

/**
 * Create a user for admin-initiated flows.
 *
 * Unlike normal signup, this function:
 * - Leaves the password unset (`null`); the user must set it later via a password reset/onboarding link
 * - Marks the email as verified immediately because this route is only called by admins
 * - Does NOT create a personal organisation (user will be added to real org)
 * - Returns the user immediately without side effects
 */
export const createAdminUser = async ({ name, email }: CreateAdminUserOptions) => {
  const userExists = await prisma.user.findFirst({
    where: {
      email: email.toLowerCase(),
    },
  });

  if (userExists) {
    throw new AppError(AppErrorCode.ALREADY_EXISTS, {
      message: 'User with this email already exists',
      statusCode: 400,
    });
  }

  const user = await prisma.user
    .create({
      data: {
        name,
        email: email.toLowerCase(),
        password: null,
        // Verifying the email here instead of the password reset flow to reduce the
        // attack surface. This route is only called by admins.
        emailVerified: new Date(),
      },
    })
    .catch((err) => {
      // The pre-check above is not atomic: a concurrent request can insert the
      // same email between the check and the insert. The unique constraint is
      // the source of truth, so surface its violation as the same error.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(AppErrorCode.ALREADY_EXISTS, {
          message: 'User with this email already exists',
          statusCode: 400,
        });
      }

      throw err;
    });

  return user;
};
