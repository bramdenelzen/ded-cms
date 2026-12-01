"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, type Role, type User } from "../api";
import { Button, Dialog, FormField, Loading, PageHeader, useAdmin, useLoad } from "../ui";

const ROLE_HELP: Record<Role, string> = {
  admin: "Everything, including users",
  editor: "Pages, collections, fields, media and publishing",
  viewer: "Can look but not change anything",
};

export function UsersView() {
  const { user: me, toast, confirm } = useAdmin();
  const { data, reload } = useLoad("users", () => api.get<User[]>("users"));
  const [inviting, setInviting] = useState(false);
  if (me.role !== "admin") return <div className="page"><div className="notice error">Only admins can manage users.</div></div>;
  return (
    <div className="page">
      <PageHeader
        title="Users"
        actions={
          <Button variant="primary" onClick={() => setInviting(true)}>
            <Plus /> Add user
          </Button>
        }
      />
      <div className="card">
        {!data ? (
          <Loading />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id}>
                  <td>{u.name || "—"}</td>
                  <td className="muted">{u.email}</td>
                  <td>
                    <select
                      className="select"
                      style={{ width: 130 }}
                      aria-label={`Role of ${u.email}`}
                      value={u.role}
                      onChange={async (e) => {
                        try {
                          await api.patch(`users/${u.id}`, { role: e.target.value });
                          reload();
                        } catch (err: any) {
                          toast(err.message, { error: true });
                        }
                      }}
                    >
                      <option value="admin">Admin</option>
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {u.id !== me.id && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon
                        aria-label={`Remove ${u.email}`}
                        onClick={async () => {
                          const ok = await confirm({
                            title: `Remove ${u.email}?`,
                            message: "They can no longer sign in to the admin.",
                            confirmLabel: "Remove user",
                            danger: true,
                          });
                          if (!ok) return;
                          try {
                            await api.del(`users/${u.id}`);
                            reload();
                          } catch (err: any) {
                            toast(err.message, { error: true });
                          }
                        }}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card card-body small">
        {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
          <div key={r}>
            <strong style={{ textTransform: "capitalize" }}>{r}</strong>: <span className="muted">{ROLE_HELP[r]}</span>
          </div>
        ))}
      </div>
      {inviting && (
        <AddUserDialog
          onClose={() => setInviting(false)}
          onDone={() => {
            setInviting(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

function AddUserDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "editor" as Role });
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      title="Add user"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={async () => {
              try {
                await api.post("users", form);
                onDone();
              } catch (e: any) {
                setError(e.message);
              }
            }}
          >
            Add user
          </Button>
        </>
      }
    >
      <FormField label="Name" htmlFor="au-name">
        <input id="au-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </FormField>
      <FormField label="Email" required htmlFor="au-email">
        <input id="au-email" type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </FormField>
      <FormField label="Temporary password" required htmlFor="au-pw" help="At least 8 characters. Share it securely; they can change it under their account.">
        <input id="au-pw" type="text" className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="off" />
      </FormField>
      <FormField label="Role" htmlFor="au-role" help={ROLE_HELP[form.role]}>
        <select id="au-role" className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
          <option value="admin">Admin</option>
          <option value="editor">Editor</option>
          <option value="viewer">Viewer</option>
        </select>
      </FormField>
      {error && <div className="notice error">{error}</div>}
    </Dialog>
  );
}

export function AccountView() {
  const { user, setUser, toast } = useAdmin();
  const [name, setName] = useState(user.name);
  const [password, setPassword] = useState("");
  return (
    <div className="page">
      <PageHeader title="Your account" />
      <div className="card card-body stack" style={{ maxWidth: 480 }}>
        <FormField label="Email">
          <input className="input" value={user.email} disabled />
        </FormField>
        <FormField label="Name" htmlFor="ac-name">
          <input id="ac-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="New password" htmlFor="ac-pw" help="Leave empty to keep your current password. Changing it logs you out everywhere.">
          <input id="ac-pw" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </FormField>
        <div>
          <Button
            variant="primary"
            onClick={async () => {
              try {
                const u = await api.patch<User>("me", { name, password: password || undefined });
                if (password) {
                  setUser(null);
                  return;
                }
                setUser(u);
                toast("Saved");
              } catch (e: any) {
                toast(e.message, { error: true });
              }
            }}
          >
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}
