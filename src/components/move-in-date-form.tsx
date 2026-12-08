"use client";
import { useState } from "react";
import type { Data, Tenancy } from "@/lib/types";
import { istToday, rupees } from "@/lib/rules";
import { moveInDatePreview } from "@/lib/move-in-date";
import { rpc } from "@/lib/supabase";
import { Field, Form } from "./forms";

export function MoveInDateForm({ tenancy, data, onSaved }: { tenancy: Tenancy; data: Data; onSaved: () => Promise<void> }) {
  const [date, setDate] = useState(tenancy.start_date);
  const preview = moveInDatePreview(tenancy, date, data);
  const unit = data.units.find((unit) => unit.id === tenancy.unit_id);
  return <Form label="Save move-in date" onSubmit={async () => {
    if (preview.error) throw new Error(preview.error);
    await rpc("edit_move_in_date", { p_tenancy: tenancy.id, p_start: date, p_expected_start: tenancy.start_date });
    await onSaved();
  }}>
    <p>{data.tenants.find((tenant) => tenant.id === tenancy.tenant_id)?.full_name} · {data.apartments.find((apartment) => apartment.id === unit?.apartment_id)?.name} · Flat {unit?.flat_number}</p>
    <p>Current move-in date: {tenancy.start_date}</p>
    <Field label="New move-in date">
      <input type="date" min="2000-01-01" max={tenancy.end_date && tenancy.end_date < istToday() ? tenancy.end_date : istToday()}
        required value={date} onChange={(event) => setDate(event.target.value)} />
    </Field>
    {preview.error ? <p role="alert" className="error">{preview.error}</p> : <p role="status">
      {preview.addedMonths} earlier rent months will be added at {rupees(tenancy.rent_amount)} per month. {preview.removedMonths} earlier rent records without payment history will be removed.
    </p>}
    <p>Rent uses full months, without daily proration. The preceding vacancy dates and estimated loss will be recalculated. If the corrected move-in predates initial vacancy tracking, tracking will start at the corrected date. Existing payments and utility bills are kept.</p>
  </Form>;
}
