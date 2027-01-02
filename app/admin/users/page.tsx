import { loadUsers } from "@/lib/screens/admin";
import { AddUserDialog } from "@/components/admin/add-user-dialog";
import { UsersTable } from "@/components/admin/users-table";
import { requireRole } from "@/lib/dal";

export default async function AdminUsersPage() {
  const me = await requireRole("admin");

  const users = await loadUsers().catch((error: Error) => error);

  if (users instanceof Error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <p className="text-sm text-red-500">
          Greška pri učitavanju korisnika: {users.message}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold text-foreground">Korisnici</h1>
        <AddUserDialog />
      </div>

      <UsersTable users={users} currentUserId={me.id} />
    </div>
  );
}
