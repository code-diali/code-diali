// Phase 2 — Controlled ADMIN bootstrap (ADR-017).
// The installation supplies the new administrator's own email and password;
// no account or secret is preconfigured in Git.
//
// Idempotency contract for explicit maintenance runs:
//   - If the ADMIN_EMAIL user does not exist → create it as role ADMIN with the
//     supplied password (hashed, bcrypt cost 10).
//   - If it already exists → promote it to ADMIN + isActive (but NEVER overwrite
//     its passwordHash, so an existing admin's password is never clobbered).
// A fresh installation sets ADMIN_CREATE_ONLY=true and refuses any non-empty
// database or an already-existing administrator email.

import 'dotenv/config';
import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error(
      'ADMIN_EMAIL and ADMIN_PASSWORD must be provided by the installation for the admin seed.',
    );
  }
  if (password.length < 12) {
    throw new Error('ADMIN_PASSWORD must contain at least 12 characters.');
  }

  const createOnly = process.env.ADMIN_CREATE_ONLY === 'true';
  let admin: { email: string; role: Role; isActive: boolean };
  if (createOnly) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new Error('Refusing installation bootstrap: the administrator email already exists.');
    }
    const userCount = await prisma.user.count();
    if (userCount !== 0) {
      throw new Error('Refusing installation bootstrap: the database is not empty.');
    }
    admin = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(password, 10),
        name: 'Platform Admin',
        role: Role.ADMIN,
        isActive: true,
      },
    });
  } else {
    admin = await prisma.user.upsert({
      where: { email },
      update: {
        // Never reset an existing account's password; just ensure it is an active ADMIN.
        role: Role.ADMIN,
        isActive: true,
        name: 'Platform Admin',
      },
      create: {
        email,
        passwordHash: await bcrypt.hash(password, 10),
        name: 'Platform Admin',
        role: Role.ADMIN,
        isActive: true,
      },
    });
  }

  console.log(`Admin ensured (role=${admin.role}, isActive=${admin.isActive}).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());