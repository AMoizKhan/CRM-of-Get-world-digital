import { notFound } from "next/navigation";
import { ClientForm } from "@/components/forms/client-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { getClient } from "@/lib/services/clients";
import { activeUsers } from "@/lib/services/options";

export default async function EditClientPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "clients.update")) return <Forbidden />;
  const { id } = await params;
  const [client, managers] = await Promise.all([getClient(user, id), activeUsers()]);
  if (!client) notFound();
  return (
    <div>
      <PageHeader
        title="Edit client"
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Clients", href: "/dashboard/clients" },
          { label: client.name, href: `/dashboard/clients/${client.id}` },
          { label: "Edit" },
        ]}
      />
      <ClientForm
        id={client.id}
        managers={managers}
        initial={{
          name: client.name,
          companyName: client.companyName || "",
          email: client.email || "",
          phone: client.phone || "",
          altPhone: client.altPhone || "",
          website: client.website || "",
          country: client.country || "",
          city: client.city || "",
          address: client.address || "",
          type: client.type,
          status: client.status,
          managerId: client.managerId || "",
          notes: client.notes || "",
        }}
      />
    </div>
  );
}
