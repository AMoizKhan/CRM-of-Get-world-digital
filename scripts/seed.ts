import "dotenv/config";
import { Pool } from "pg";
import { createPgDbClient } from "../src/lib/db/engine";
import { hashPassword } from "../src/lib/auth/password";
import { PERMISSIONS, ROLE_PERMISSIONS } from "../src/lib/permissions/catalog";

function buildSeedPoolConfig(connectionString: string | undefined) {
  const raw = connectionString?.trim() || "";
  if (!raw) throw new Error("DATABASE_URL is not set.");
  if (!raw.includes(".supabase.") && !raw.includes(".pooler.")) {
    return { connectionString: raw };
  }
  try {
    const url = new URL(raw);
    url.searchParams.delete("sslmode");
    return { connectionString: url.toString(), ssl: { rejectUnauthorized: false } };
  } catch {
    return {
      connectionString: raw.replace(/([?&])sslmode=[^&]*&?/i, "$1").replace(/[?&]$/, ""),
      ssl: { rejectUnauthorized: false },
    };
  }
}

const pool = new Pool(buildSeedPoolConfig(process.env.DATABASE_URL));
const db = createPgDbClient(pool);

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME || "GetWorld Owner";
  if (!email || !password || password.length < 4) {
    throw new Error("Set SEED_ADMIN_EMAIL and a SEED_ADMIN_PASSWORD of at least 4 characters.");
  }
  if (process.env.NODE_ENV === "production" && process.env.SEED_DEMO === "true") {
    throw new Error("Refusing to load demo data when NODE_ENV is production.");
  }

  for (const [key, description, moduleName] of PERMISSIONS) {
    await db.permission.upsert({
      where: { key },
      update: { description, module: moduleName },
      create: { key, description, module: moduleName },
    });
  }

  const roleNames = [
    ["SUPER_ADMIN", "Full access to the business and system settings.", true],
    ["ADMIN", "Manages clients, delivery, and finance. Cannot change Super Admins.", true],
    ["TEAM_MEMBER", "Works on assigned projects, tasks, and tickets.", true],
  ] as const;

  for (const [roleName, description, isSystem] of roleNames) {
    const role = await db.role.upsert({
      where: { name: roleName },
      update: { description, isSystem },
      create: { name: roleName, description, isSystem },
    });
    const keys = ROLE_PERMISSIONS[roleName];
    const permissions = await db.permission.findMany({ where: { key: { in: [...keys] } } });
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    await db.rolePermission.createMany({
      data: permissions.map((permission: { id: string }) => ({ roleId: role.id, permissionId: permission.id })),
    });
  }

  await db.companySetting.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      companyName: "GetWorld Digital",
      website: "https://www.getworlddigital.com",
      email: "info@getworlddigital.com",
      phone: "+1 713 659 9748",
      address: "30 N Gould St, Sheridan, WY 82801, USA",
      invoicePrefix: "GWD",
      currency: "USD",
      timezone: "Asia/Karachi",
      taxRate: "0",
    },
  });

  const superRole = await db.role.findUniqueOrThrow({ where: { name: "SUPER_ADMIN" } });
  const passwordHash = await hashPassword(password);
  const owner = await db.user.upsert({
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
  const adminRole = await db.role.findUniqueOrThrow({ where: { name: "ADMIN" } });
  const memberRole = await db.role.findUniqueOrThrow({ where: { name: "TEAM_MEMBER" } });

  const admin = await db.user.upsert({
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
  const member = await db.user.upsert({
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

  const client = await db.client.upsert({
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

  const project = await db.project.upsert({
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

  await db.projectMember.upsert({
    where: { projectId_userId: { projectId: project.id, userId: member.id } },
    update: {},
    create: { projectId: project.id, userId: member.id, projectRole: "Developer" },
  });

  await db.task.upsert({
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

  await db.lead.upsert({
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
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
