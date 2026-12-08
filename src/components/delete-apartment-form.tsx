"use client";
import type { Apartment, Data } from "@/lib/types";
import { rpc } from "@/lib/supabase";
import { Field, Form } from "./forms";
import { Button } from "./ui/button";

export function DeleteApartmentForm({ apartment, data, onDeleted, onCancel }: {
  apartment: Apartment;
  data: Data;
  onDeleted: () => Promise<void>;
  onCancel: () => void;
}) {
  const unitCount = data.units.filter((unit) => unit.apartment_id === apartment.id).length;
  return <Form label="Permanently delete apartment" onSubmit={async (form) => {
    const name = String(form.get("confirm_name") ?? "").trim();
    if (name !== apartment.name) throw new Error("Type the apartment name exactly to confirm deletion.");
    await rpc("delete_apartment", { p_apartment: apartment.id, p_confirm_name: name });
    await onDeleted();
  }}>
    <p>This permanently deletes <strong>{apartment.name}</strong> and all {unitCount} flats, including inactive flats.</p>
    <p>Its tenancies, vacancy records, rent, payments, electricity and water bills, and related reminder and change history will also be deleted. Tenant profiles are deleted unless they have a tenancy in another apartment.</p>
    <p>This cannot be undone. Download a full backup in Settings first if you need to keep these records.</p>
    <Field label="Type the apartment name to confirm" hint={apartment.name}>
      <input name="confirm_name" required autoComplete="off" />
    </Field>
    <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
  </Form>;
}
