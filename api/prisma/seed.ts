import crypto from 'node:crypto';
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const defaultGroup = await prisma.group.upsert({
    where: { id: 1 },
    update: {},
    create: {
      name: 'Grupo por defecto',
      type: 1,
    },
  });

  await prisma.group.upsert({
    where: { id: 2 },
    update: {},
    create: {
      name: 'Grupo compartido',
      type: 2,
    },
  });

  const existingAdmin = await prisma.user.findFirst({
    where: { isAdmin: true },
  });

  if (!existingAdmin) {
    const initialPassword =
      process.env.SEED_ADMIN_PASSWORD || crypto.randomBytes(12).toString('base64url');
    const passwordHash = await argon2.hash(initialPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    await prisma.user.create({
      data: {
        username: 'admin',
        nickname: 'Administrador',
        passwordHash,
        groupId: defaultGroup.id,
        isAdmin: true,
        status: 1,
      },
    });

    console.log('======================================================');
    console.log('Usuario administrador inicial creado:');
    console.log('  Usuario:    admin');
    console.log(`  Contraseña: ${initialPassword}`);
    console.log('Cámbiala inmediatamente tras el primer inicio de sesión.');
    console.log('======================================================');
  } else {
    console.log('Ya existe un usuario administrador. Seed omitido.');
  }
}

main()
  .catch((err) => {
    console.error('Error ejecutando seed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
