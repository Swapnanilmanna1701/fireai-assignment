"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import type { Apartment, Data, Unit } from "@/lib/types";
import { rupees, unitOccupancy } from "@/lib/rules";
import { Button } from "./ui/button";
import { PaginatedList } from "./ui/paginated-list";
import { Field } from "./forms";

export function UnitsManager({ data, apartment, loaded, onSelectApartment, onMoveIn, onMoveOut, onDetails, onDeleteApartment }: {
  data: Data;
  apartment?: Apartment;
  loaded: boolean;
  onSelectApartment: (id: string) => void;
  onMoveIn: (unit: Unit) => void;
  onMoveOut: (unit: Unit) => void;
  onDetails: (unit: Unit) => void;
  onDeleteApartment: (apartment: Apartment) => void;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  useEffect(() => {
    setSearch("");
    setStatus("All");
  }, [apartment?.id]);
  const rows = data.units.filter((unit) => unit.active && unit.apartment_id === apartment?.id)
    .map((unit) => ({ unit, ...unitOccupancy(unit, data) }))
    .sort((a, b) => a.unit.flat_number.localeCompare(b.unit.flat_number, undefined, { numeric: true }));
  const visible = rows.filter((row) => (status === "All" || row.occupied === (status === "Occupied"))
    && `${row.unit.flat_number} ${row.unit.unit_type} ${row.resident?.full_name ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="panel units-manager" aria-label="Apartment units">
    <div className="units-manager-filters">
      <Field label="Select apartment">
        <select value={apartment?.id ?? ""} disabled={!loaded || !data.apartments.length} onChange={(event) => onSelectApartment(event.target.value)}>
          {!data.apartments.length && <option value="">No apartments yet</option>}
          {data.apartments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      <Field label="Occupancy">
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option>All</option><option>Vacant</option><option>Occupied</option>
        </select>
      </Field>
      <label className="search"><Search size={17} /><input aria-label="Search units" placeholder="Find a flat, type, or resident" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
    </div>
    {!loaded ? <p role="status">Waiting for unit records. Use Refresh records to retry if needed.</p>
      : !apartment ? <div className="empty-state compact"><h2>Add your first apartment</h2><p>Choose Add apartment above, then add the flats in that building.</p></div>
        : <>
          <div className="section-heading"><div><h2>{apartment.name}</h2><p>{rows.length} flats · {rows.filter((row) => row.occupied).length} occupied · {rows.filter((row) => !row.occupied).length} vacant</p></div><Button variant="danger" onClick={() => onDeleteApartment(apartment)}>Delete apartment</Button></div>
          <p className="muted units-occupancy-note">Current occupancy is separate from rent payment status. Marking a flat occupied adds a resident; marking it vacant records their move-out and keeps rent history.</p>
          {!visible.length ? <div className="empty-state compact"><h3>{rows.length ? "No flats match your filters" : "No flats in this apartment yet"}</h3><p>{rows.length ? "Try a different flat number or occupancy filter." : "Choose Add unit above to create the first flat."}</p></div>
            : <PaginatedList key={JSON.stringify([apartment?.id, status, search])} items={visible} label="Flats">{(pageRows) => <div className="table-scroll units-table" tabIndex={0} role="region" aria-label="Flats and current occupancy">
              <table role="table">
                <caption className="sr-only">Flats and current occupancy in {apartment.name}</caption>
                <thead><tr><th scope="col">Flat number</th><th scope="col">Flat type</th><th scope="col">Occupancy</th><th scope="col">Current resident</th><th scope="col">Recorded headcount</th><th scope="col">Monthly rent</th><th scope="col">Manage</th></tr></thead>
                <tbody>{pageRows.map((row) => <tr key={row.unit.id}>
                  <th scope="row"><span className="unit-cell-label" aria-hidden="true">Flat number</span>{row.unit.flat_number}</th>
                  <td><span className="unit-cell-label" aria-hidden="true">Flat type</span>{row.unit.unit_type}</td>
                  <td><span className="unit-cell-label" aria-hidden="true">Occupancy</span><span className={`badge ${row.occupied ? "paid" : "vacant"}`}>{row.occupied ? "Occupied" : "Vacant"}</span></td>
                  <td className="unit-resident"><span className="unit-cell-label" aria-hidden="true">Current resident</span>{row.occupied ? <div><strong>{row.resident?.full_name || "Resident unavailable"}</strong>
                    {row.resident?.phone && <div>{row.resident.phone}</div>}{row.resident?.email && <div>{row.resident.email}</div>}
                    <div>Joined {row.tenancy?.start_date}</div></div> : "No resident"}</td>
                  <td><span className="unit-cell-label" aria-hidden="true">Recorded headcount</span>{row.unit.resident_count ?? "—"}</td>
                  <td><span className="unit-cell-label" aria-hidden="true">Monthly rent</span>{rupees(row.unit.allotted_rent)}</td>
                  <td className="unit-manage"><div className="unit-table-actions">
                    <Button variant={row.occupied ? "secondary" : "primary"} onClick={() => row.occupied ? onMoveOut(row.unit) : onMoveIn(row.unit)}>{row.occupied ? "Mark vacant" : "Mark occupied"}</Button>
                    <Button variant="ghost" onClick={() => onDetails(row.unit)}>View details</Button>
                  </div></td>
                </tr>)}</tbody>
              </table>
            </div>}</PaginatedList>}
        </>}
  </section>;
}
