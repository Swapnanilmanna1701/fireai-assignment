"use client";
import { useState } from "react";
import { Download, Search, Upload } from "lucide-react";
import type { Data, Tenant, Tenancy, Unit } from "@/lib/types";
import { rupees, unitOccupancy } from "@/lib/rules";
import { download, tenantCSVHeaders, toCSV } from "@/lib/csv";
import { Button } from "./ui/button";
import { PaginatedList } from "./ui/paginated-list";
import { Field } from "./forms";
import { Dialog } from "./ui/dialog";
import { TenantReminderContactForm } from "./tenant-reminder-settings";
import { MoveInDateForm } from "./move-in-date-form";

export function TenantsManager({ data, loaded, onImport, onDetails, onSaved }: {
  data: Data;
  loaded: boolean;
  onImport: () => void;
  onDetails: (unit: Unit) => void;
  onSaved: () => Promise<void>;
}) {
  const [apartmentId, setApartmentId] = useState("");
  const [search, setSearch] = useState("");
  const [contact, setContact] = useState<Tenant | null>(null);
  const [editingDate, setEditingDate] = useState<Tenancy | null>(null);
  const rows = data.units.filter((unit) => unit.active && (!apartmentId || unit.apartment_id === apartmentId))
    .map((unit) => ({ unit, apartment: data.apartments.find((item) => item.id === unit.apartment_id), ...unitOccupancy(unit, data) }))
    .filter((row) => row.occupied && `${row.resident?.full_name ?? ""} ${row.apartment?.name ?? ""} ${row.unit.flat_number} ${row.unit.unit_type}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => (a.apartment?.name ?? "").localeCompare(b.apartment?.name ?? "") || a.unit.flat_number.localeCompare(b.unit.flat_number, undefined, { numeric: true }));
  return <section className="panel units-manager" aria-label="Tenants">
    <div className="section-heading tenants-heading">
      <div><h2>Current tenants</h2><p>Residents added in Units appear here automatically. Move-outs stay in the flat’s history.</p></div>
      <div className="unit-table-actions">
        <Button variant="secondary" disabled={!loaded} onClick={onImport}><Upload size={17} />Import tenants CSV</Button>
        <Button variant="secondary" disabled={!loaded || !rows.length || rows.some((row) => !row.resident || !row.apartment)} onClick={() => download("tenants.csv", toCSV([
          tenantCSVHeaders,
          ...rows.map((row) => [row.resident!.full_name, row.apartment!.name, row.unit.flat_number, row.resident!.phone, row.tenancy!.start_date, row.resident!.email ?? ""]),
        ]))}><Download size={17} />Export tenants CSV</Button>
      </div>
    </div>
    <div className="units-manager-filters">
      <Field label="Apartment"><select value={apartmentId} onChange={(event) => setApartmentId(event.target.value)}>
        <option value="">All apartments</option>
        {data.apartments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></Field>
      <label className="search"><Search size={17} /><input aria-label="Search tenants" placeholder="Find a tenant, apartment, or flat" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
    </div>
    {!loaded ? <p role="status">Waiting for tenant records. Use Refresh to retry if needed.</p>
      : !rows.length ? <div className="empty-state compact"><h3>No tenants to show</h3><p>Mark a flat occupied in Units and enter the resident’s details, or import a tenants CSV. Check your filters if you already have residents.</p></div>
        : <>
          <p className="units-occupancy-note">{rows.length} current tenants · Export includes the tenants matching these filters.</p>
          <PaginatedList key={JSON.stringify([apartmentId, search])} items={rows} label="Tenants">{(pageRows) => <div className="table-scroll units-table" tabIndex={0} role="region" aria-label="Tenants table, scroll horizontally on smaller screens">
            <table>
              <caption className="sr-only">Current tenants and their flats</caption>
              <thead><tr>{tenantCSVHeaders.map((name) => <th scope="col" key={name}>{name}</th>)}<th scope="col">Rent</th><th scope="col">Flat Type</th><th scope="col">Details</th></tr></thead>
              <tbody>{pageRows.map((row) => <tr key={row.unit.id}>
                <th scope="row">{row.resident?.full_name ?? "Resident unavailable"}</th>
                <td>{row.apartment?.name ?? "Apartment unavailable"}</td><td>{row.unit.flat_number}</td>
                <td>{row.resident?.phone || "—"}</td><td>{row.tenancy?.start_date}</td><td>{row.resident?.email || "—"}</td>
                <td>{rupees(row.unit.allotted_rent)}</td><td>{row.unit.unit_type}</td>
                <td><Button variant="ghost" onClick={() => onDetails(row.unit)}>View flat {row.unit.flat_number}</Button>
                  {row.tenancy && <Button variant="ghost" onClick={() => setEditingDate(row.tenancy!)}>Edit move-in date</Button>}
                  {row.resident && <Button variant="ghost" onClick={() => setContact(row.resident!)}>Edit email / phone</Button>}</td>
              </tr>)}</tbody>
            </table>
          </div>}</PaginatedList>
        </>}
    <Dialog open={!!contact} onClose={() => setContact(null)} title="Edit tenant contact">
      {contact && <TenantReminderContactForm tenant={contact} onSaved={async () => { setContact(null); await onSaved(); }} />}
    </Dialog>
    <Dialog open={!!editingDate} onClose={() => setEditingDate(null)} title="Edit move-in date">
      {editingDate && <MoveInDateForm key={editingDate.id} tenancy={editingDate} data={data} onSaved={async () => { setEditingDate(null); await onSaved(); }} />}
    </Dialog>
  </section>;
}
