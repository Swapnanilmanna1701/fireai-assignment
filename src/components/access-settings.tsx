"use client";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { z } from "zod";
import { Form, Field } from "./forms";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { rpc } from "@/lib/supabase";
import type { AppRole } from "@/lib/rbac";
type Member = { user_id: string; role: AppRole };
export function AccessSettings({
  currentUserId,
  onChanged,
}: {
  currentUserId: string;
  onChanged: () => Promise<void>;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  async function refresh() {
    try {
      setMembers(await rpc("list_members", {}));
      setError("");
    } catch (e) {
      setMembers([]);
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>Account access</h2>
          <p>Owners control access. Administrators manage rental records.</p>
        </div>
        <ShieldCheck size={20} />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {members.map((member) => (
        <div className="setting-row" key={member.user_id}>
          <span>
            <strong style={{ overflowWrap: "anywhere" }}>
              {member.user_id === currentUserId
                ? "Your account"
                : member.user_id}
            </strong>
            <small>
              {member.role === "owner"
                ? "Owner · full access"
                : "Administrator · rental operations"}
            </small>
          </span>
        </div>
      ))}
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Manage account access
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Manage account access"
        description="Use an existing Supabase Auth user ID. The last owner cannot be removed."
      >
        <Form
          label="Apply access change"
          onSubmit={async (f) => {
            const user = z.uuid().parse(String(f.get("user_id")).trim());
            const role = f.get("role");
            await rpc("set_user_role", {
              p_user_id: user,
              p_role: role === "remove" ? null : role,
            });
            setOpen(false);
            await onChanged();
            await refresh();
          }}
        >
          <Field label="Supabase Auth user ID">
            <input
              name="user_id"
              required
              placeholder="00000000-0000-4000-8000-000000000000"
              autoComplete="off"
            />
          </Field>
          <Field label="Access">
            <select name="role" defaultValue="admin">
              <option value="admin">Administrator · rental operations</option>
              <option value="owner">Owner · full access</option>
              <option value="remove">Remove workspace access</option>
            </select>
          </Field>
          <label className="check">
            <input type="checkbox" required />I confirm this account access
            change.
          </label>
        </Form>
      </Dialog>
    </section>
  );
}
