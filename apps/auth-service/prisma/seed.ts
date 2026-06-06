import { PrismaClient } from '../src/generated/prisma';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash('password123', 12);

  const users = [
    { email: 'admin@ticketing.dev', name: 'Admin User', role: 'admin' as const },
    { email: 'organizer@ticketing.dev', name: 'Event Organizer', role: 'organizer' as const },
    { email: 'buyer@ticketing.dev', name: 'Ticket Buyer', role: 'buyer' as const },
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        email: u.email,
        name: u.name,
        role: u.role,
        passwordHash,
      },
    });
  }

  console.log('Auth seed complete. Test users: admin@, organizer@, buyer@ticketing.dev / password123');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
