import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { PERMISSIONS, ROLE_PERMISSIONS } from "../src/lib/permissions/catalog";

function buildSeedPoolConfig(connectionString: string | undefined) {
  const raw = connectionString?.trim() || "";
  if (!raw.includes(".supabase.")) return { connectionString: raw };
  try {
    const url = new URL(raw);
    url.searchParams.delete("sslmode");
    return { connectionString: url.toString(), ssl: { rejectUnauthorized: false } };
  } catch {
    return { connectionString: raw, ssl: { rejectUnauthorized: false } };
  }
}

const adapter = new PrismaPg(buildSeedPoolConfig(process.env.DATABASE_URL));
const prisma = new PrismaClient({ adapter });

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME || "GetWorld Owner";
  if (!email || !password || password.length < 12) {
    throw new Error("Set SEED_ADMIN_EMAIL and a SEED_ADMIN_PASSWORD of at least 12 characters.");
  }
  if (process.env.NODE_ENV === "production" && process.env.SEED_DEMO === "true") {
    throw new Error("Refusing to load demo data when NODE_ENV is production.");
  }

  for (const [key, description, module] of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key },
      update: { description, module },
      create: { key, description, module },
    });
  }

  const roleNames = [
    ["SUPER_ADMIN", "Full access to the business and system settings.", true],
    ["ADMIN", "Manages clients, delivery, and finance. Cannot change Super Admins.", true],
    ["TEAM_MEMBER", "Works on assigned projects, tasks, and tickets.", true],
  ] as const;

  for (const [roleName, description, isSystem] of roleNames) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      update: { description, isSystem },
      create: { name: roleName, description, isSystem },
    });
    const keys = ROLE_PERMISSIONS[roleName];
    const permissions = await prisma.permission.findMany({ where: { key: { in: [...keys] } } });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
    });
  }

  await prisma.companySetting.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      companyName: "GetWorld Digital",
      website: "https://getworld.digital",
      email: "hello@getworld.digital",
      phone: "+92 300 0000000",
      address: "GetWorld Digital, Pakistan",
      invoicePrefix: "GWD",
      currency: "USD",
      timezone: "Asia/Karachi",
      taxRate: "0",
    },
  });

  const superRole = await prisma.role.findUniqueOrThrow({ where: { name: "SUPER_ADMIN" } });
  const passwordHash = await hashPassword(password);
  const owner = await prisma.user.upsert({
    where: { email },
    update: { name, roleId: superRole.id, status: "ACTIVE", deletedAt: null },
    create: {
      name,
      email,
      passwordHash,
      roleId: superRole.id,
      designation: "Owner",
      department: "Management",
      status: "ACTIVE",
    },
  });

  if (process.env.SEED_DEMO === "true") {
    await seedDemo(owner.id);
  }

  console.log(`Super Admin ready: ${email}`);
}

async function seedDemo(ownerId: string) {
  const demoPassword = await hashPassword(process.env.SEED_DEMO_PASSWORD || "Demo-Team-Only-2026!");
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: "ADMIN" } });
  const memberRole = await prisma.role.findUniqueOrThrow({ where: { name: "TEAM_MEMBER" } });

  const admin = await prisma.user.upsert({
    where: { email: "admin@getworld.digital" },
    update: {},
    create: {
      name: "Amina Khan",
      email: "admin@getworld.digital",
      passwordHash: demoPassword,
      roleId: adminRole.id,
      designation: "Operations Admin",
      department: "Operations",
      status: "ACTIVE",
    },
  });
  const member = await prisma.user.upsert({
    where: { email: "member@getworld.digital" },
    update: {},
    create: {
      name: "Bilal Ahmed",
      email: "member@getworld.digital",
      passwordHash: demoPassword,
      roleId: memberRole.id,
      designation: "Developer",
      department: "Delivery",
      status: "ACTIVE",
    },
  });

  const client = await prisma.client.upsert({
    where: { id: "seed-client-northstar" },
    update: {},
    create: {
      id: "seed-client-northstar",
      name: "Northstar Retail",
      companyName: "Northstar Retail",
      email: "hello@northstar.example",
      phone: "+1 202 555 0148",
      country: "United States",
      city: "Austin",
      address: "120 Market Street, Austin",
      type: "COMPANY",
      status: "ACTIVE",
      managerId: admin.id,
    },
  });

  const project = await prisma.project.upsert({
    where: { code: "GW-1001" },
    update: {},
    create: {
      name: "Northstar Commerce Rebuild",
      code: "GW-1001",
      clientId: client.id,
      description: "Rebuild the storefront and connect the inventory feed.",
      startDate: new Date("2026-11-01"),
      deadline: new Date("2026-12-20"),
      estimatedBudget: "12000.00",
      finalAmount: "12000.00",
      managerId: admin.id,
      priority: "HIGH",
      status: "IN_PROGRESS",
    },
  });

  await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId: project.id, userId: member.id } },
    update: {},
    create: { projectId: project.id, userId: member.id, projectRole: "Developer" },
  });

  await prisma.task.upsert({
    where: { id: "seed-task-catalog" },
    update: {},
    create: {
      id: "seed-task-catalog",
      title: "Publish the product catalog",
      description: "Connect the category tree and verify prices.",
      projectId: project.id,
      assigneeId: member.id,
      createdById: ownerId,
      deadline: new Date("2026-12-12"),
      priority: "HIGH",
      status: "IN_PROGRESS",
    },
  });

  await prisma.lead.upsert({
    where: { id: "seed-lead-harbor" },
    update: {},
    create: {
      id: "seed-lead-harbor",
      name: "Harbor Clinics",
      company: "Harbor Clinics",
      email: "ops@harbor.example",
      source: "REFERRAL",
      estimatedBudget: "8000.00",
      interestedService: "Website and booking system",
      assignedUserId: admin.id,
      nextFollowUp: new Date("2026-12-10"),
      status: "QUALIFIED",
    },
  });

  console.log("Demo users: admin@getworld.digital and member@getworld.digital");
  console.log("Demo password comes from SEED_DEMO_PASSWORD or Demo-Team-Only-2026!");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
