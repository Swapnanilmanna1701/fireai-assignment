import { describe, it, expect } from "vitest";
import {
  daysBetween,
  estimatedLoss,
  history,
  istToday,
  monthlyTotals,
  recordStatus,
  unitSummary,
  vacancyFlagged,
} from "../src/lib/rules";
import {
  emptyData,
  type Data,
  type Payment,
  type RentRecord,
} from "../src/lib/types";
const record: RentRecord = {
  id: "r1",
  tenancy_id: "t1",
  unit_id: "u1",
  month: "2026-01-01",
  amount_due: 10000,
  due_date: "2026-01-05",
};
const payment: Payment = {
  id: "p1",
  rent_record_id: "r1",
  amount: 5000,
  paid_on: "2026-01-05",
  mode: "upi",
  reference: "",
  note: "",
  voided_at: null,
  void_reason: null,
  created_at: "2026-01-05",
};
const data: Data = {
  ...emptyData,
  apartments: [{ id: "a1", name: "Test property" }],
  units: [
    {
      id: "u1",
      apartment_id: "a1",
      flat_number: "T1",
      unit_type: "3BHK",
      allotted_rent: 10000,
      next_rent: null,
      next_rent_month: null,
      active: true,
    },
  ],
  rent_records: [record],
  payments: [payment],
};
describe("rent rules", () => {
  it("is paid on the 5th after full payment; pending through the 5th otherwise", () => {
    expect(recordStatus(record, 10000, "2026-01-05")).toBe("Paid");
    expect(recordStatus(record, 0, "2026-01-05")).toBe("Pending");
  });
  it("becomes overdue at midnight IST on the 6th", () => {
    expect(istToday(new Date("2026-01-05T18:29:59Z"))).toBe("2026-01-05");
    expect(istToday(new Date("2026-01-05T18:30:00Z"))).toBe("2026-01-06");
    expect(recordStatus(record, 0, "2026-01-06")).toBe("Overdue");
  });
  it("keeps a part-paid record overdue and calculates its balance", () => {
    expect(
      unitSummary(data.units[0], record.month, data, "2026-01-06"),
    ).toMatchObject({
      status: "Overdue",
      partPaid: true,
      balance: 5000,
      daysLate: 1,
    });
  });
  it("restores balance after voiding and preserves the row", () => {
    const voided = {
      ...data,
      payments: [
        { ...payment, voided_at: "2026-01-06", void_reason: "Incorrect" },
      ],
    };
    expect(monthlyTotals(voided, record.month)).toMatchObject({
      expected: 10000,
      collected: 0,
      due: 10000,
    });
    expect(voided.payments).toHaveLength(1);
  });
  it("excludes vacant units from expected and omits months with no records", () => {
    expect(monthlyTotals(data, record.month)).toMatchObject({
      expected: 10000,
      collected: 5000,
      due: 5000,
      rate: 50,
    });
    expect(history(data).map((m) => m.month)).toEqual(["2026-01-01"]);
    expect(history(data, "different-property")).toEqual([]);
    expect(monthlyTotals(data, "2025-12-01").rate).toBe(0);
  });
  it("sums multiple tenancies in a turnover month", () => {
    const d = {
      ...data,
      rent_records: [
        record,
        { ...record, id: "r2", tenancy_id: "t2", amount_due: 3000 },
      ],
    };
    expect(
      unitSummary(data.units[0], record.month, d, "2026-01-06"),
    ).toMatchObject({
      expected: 13000,
      paid: 5000,
      balance: 8000,
      status: "Overdue",
    });
  });
});
describe("vacancy rules", () => {
  it("flags on day 16, not day 15", () => {
    expect(daysBetween("2026-01-01", "2026-01-16")).toBe(15);
    expect(vacancyFlagged("2026-01-01", "2026-01-16")).toBe(false);
    expect(vacancyFlagged("2026-01-01", "2026-01-17")).toBe(true);
    expect(estimatedLoss(9000, 16)).toBe(4800);
  });
  it("handles leap years and does not count negative vacancy days", () => {
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
    expect(daysBetween("2026-03-01", "2026-02-01")).toBe(0);
  });
  it("shows historical vacancy at month end without leaking a future resident", () => {
    const d: Data = {
      ...data,
      rent_records: [],
      payments: [],
      tenancies: [
        {
          id: "t2",
          unit_id: "u1",
          tenant_id: "p2",
          start_date: "2026-03-01",
          end_date: null,
          rent_amount: 10000,
          deposit: 0,
          due_day: 5,
        },
      ],
      tenants: [
        {
          id: "p2",
          full_name: "Test future resident",
          phone: "9000000000",
          email: null,
        },
      ],
      vacancies: [
        {
          id: "v1",
          unit_id: "u1",
          start_date: "2026-01-01",
          end_date: "2026-03-01",
          flagged_at: null,
          rent_at_start: 10000,
          days_vacant: 59,
          estimated_loss: 19667,
        },
      ],
    };
    expect(
      unitSummary(d.units[0], "2026-01-01", d, "2026-04-01"),
    ).toMatchObject({ status: "Vacant", daysVacant: 30, tenant: undefined });
  });
});
