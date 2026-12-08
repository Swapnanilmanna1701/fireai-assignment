"use client";
import { ui } from "@/lib/copy";
import { useMemo, useRef, useState, type ReactNode, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Upload, FileSpreadsheet, Check, Loader2 } from "lucide-react";
import { Button } from "./ui/button";
import { rpc } from "@/lib/supabase";
import { istToday, paidFor, rupees } from "@/lib/rules";
import { apartmentNameSchema, paymentSchema, unitSchema, unitTypes } from "@/lib/validation";
import { validateImport, download, unitCSVTemplate } from "@/lib/csv";
import type { Data, Payment, RentRecord, Settings, Unit } from "@/lib/types";
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Form({
  children,
  onSubmit,
  label = "Save changes",
}: {
  children: ReactNode;
  onSubmit: (form: FormData) => Promise<void>;
  label?: string;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const values = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await onSubmit(values);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      <fieldset disabled={busy}>{children}</fieldset>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="full">
        {busy ? (
          <>
            <Loader2 className="spin" size={18} />
            {ui.saving}
          </>
        ) : (
          label
        )}
      </Button>
    </form>
  );
}
export function PaymentForm({
  record,
  data,
  payment,
  onSaved,
}: {
  record: RentRecord;
  data: Data;
  payment?: Payment;
  onSaved: () => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [request] = useState(() => crypto.randomUUID());
  const balance =
    record.amount_due -
    paidFor(record.id, data.payments) +
    (payment?.amount ?? 0);
  const form = useForm<
    z.input<typeof paymentSchema>,
    unknown,
    z.output<typeof paymentSchema>
  >({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      amount: payment?.amount ?? balance,
      paid_on: payment?.paid_on ?? istToday(),
      mode: payment?.mode ?? "upi",
      reference: payment?.reference ?? "",
      note: payment?.note ?? "",
    },
  });
  return (
    <form
      className="form"
      onSubmit={form.handleSubmit(async (values) => {
        setError("");
        try {
          if (values.amount > balance)
            throw new Error(
              "Amount exceeds the balance. Split the extra into the next month.",
            );
          await rpc("save_payment", {
            p_record: record.id,
            p_amount: values.amount,
            p_date: values.paid_on,
            p_mode: values.mode,
            p_reference: values.reference,
            p_note: values.note,
            p_request: request,
            p_payment: payment?.id ?? null,
          });
          await onSaved();
        } catch (e) {
          setError((e as Error).message);
        }
      })}
    >
      <div className="balance-banner">
        <span>{ui.balanceForThisRentRecord}</span>
        <strong>{rupees(balance)}</strong>
      </div>
      <fieldset disabled={form.formState.isSubmitting}>
        <Field label={ui.amount}>
          <input
            type="number"
            min="1"
            max={balance}
            step="1"
            inputMode="numeric"
            {...form.register("amount")}
          />
        </Field>
        <Field label={ui.paymentDate}>
          <input type="date" max={istToday()} {...form.register("paid_on")} />
        </Field>
        <div className="field">
          <span>{ui.paymentMethod}</span>
          <div className="mode-options">
            {(["cash", "upi", "bank"] as const).map((mode) => (
              <label key={mode}>
                <input type="radio" value={mode} {...form.register("mode")} />
                <span>
                  {mode === "upi"
                    ? "UPI"
                    : mode === "bank"
                      ? ui.bankTransfer
                      : "Cash"}
                </span>
              </label>
            ))}
          </div>
        </div>
        <Field label={ui.referenceOptional}>
          <input
            maxLength={200}
            {...form.register("reference")}
            placeholder={ui.transactionId}
          />
        </Field>
        <Field label={ui.noteOptional}>
          <textarea
            maxLength={1000}
            {...form.register("note")}
            placeholder={ui.anythingYouDLikeToRemember}
          />
        </Field>
      </fieldset>
      {Object.values(form.formState.errors).map((e, i) => (
        <p className="error" role="alert" key={i}>
          {e.message}
        </p>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Button className="full" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting
          ? "Saving…"
          : payment
            ? ui.saveCorrection
            : ui.savePayment}
      </Button>
      <p className="form-footnote">
        {ui.savedSecurelyWithARecordOfEveryChange}
      </p>
    </form>
  );
}
export function ApartmentForm({ data, onSaved }: { data: Data; onSaved: (id: string) => Promise<void> }) {
  return <Form label="Add apartment" onSubmit={async (form) => {
    const parsed = apartmentNameSchema.safeParse(form.get("name"));
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    if (data.apartments.some((apartment) => apartment.name.trim().toLowerCase() === parsed.data.toLowerCase()))
      throw new Error("An apartment with this name already exists. Select it from the apartment dropdown.");
    const id = await rpc("create_apartment", { p_name: parsed.data });
    await onSaved(id);
  }}>
    <Field label="Apartment name"><input name="name" required maxLength={150} placeholder="e.g. Green View Apartments" /></Field>
    <p className="muted">Create the apartment first, then add its flats.</p>
  </Form>;
}
export function UnitForm({
  data,
  onSaved,
  apartmentId,
}: {
  data: Data;
  onSaved: (apartmentId?: string) => Promise<void>;
  apartmentId?: string;
}) {
  return (
    <Form
      label={ui.addUnit}
      onSubmit={async (f) => {
        const parsed = unitSchema.safeParse({
          apartment_name: f.get("apartment"), flat_number: f.get("flat"),
          room_type: f.get("type"), allotted_rent: f.get("rent"), start_date: f.get("start"),
        });
        if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
        const unit = parsed.data;
        if (data.units.some((existing) => existing.flat_number.trim().toLowerCase() === unit.flat_number.toLowerCase()
          && data.apartments.find((apartment) => apartment.id === existing.apartment_id)?.name.trim().toLowerCase() === unit.apartment_name.toLowerCase()))
          throw new Error("This apartment already has that room / flat number.");
        await rpc("create_unit", {
          p_apartment: unit.apartment_name,
          p_flat: unit.flat_number,
          p_type: unit.room_type,
          p_rent: unit.allotted_rent,
          p_start: unit.start_date,
        });
        await onSaved(data.apartments.find((apartment) => apartment.name.trim().toLowerCase() === unit.apartment_name.toLowerCase())?.id);
      }}
    >
      <Field label="Apartment name">
        {apartmentId ? <select name="apartment" defaultValue={data.apartments.find((apartment) => apartment.id === apartmentId)?.name} required>
          {data.apartments.map((apartment) => <option key={apartment.id} value={apartment.name}>{apartment.name}</option>)}
        </select> : <><input
          name="apartment"
          list="apartments"
          maxLength={150}
          required
          placeholder={ui.selectOrEnterApartment}
        />
        <datalist id="apartments">
          {[
            ...new Set([
              ...data.apartments.map((a) => a.name),
              "Pitamatar Ashirbad",
              "Uma Shaila Kuti",
              "Shristidhar Bhaban",
            ]),
          ].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </datalist></>}
      </Field>
      <div className="form-row">
        <Field label="Room / flat number">
          <input name="flat" maxLength={50} required placeholder={ui.eG101} />
        </Field>
        <Field label={ui.unitType}>
          <input
            name="type"
            list="unit-types"
            required
            maxLength={80}
            placeholder="1BHK, 2BHK, or 3BHK"
          />
          <datalist id="unit-types">
            {unitTypes.map((type) => <option key={type} value={type} />)}
          </datalist>
        </Field>
      </div>
      <Field label={ui.monthlyRent}>
        <input
          name="rent"
          type="number"
          min="0"
          max="10000000"
          step="1"
          required
        />
      </Field>
      <Field label={ui.vacantSince} hint={ui.forAnOccupiedUnitUseTheMoveIn}>
        <input
          name="start"
          type="date"
          min="2000-01-01"
          max={istToday()}
          defaultValue={istToday()}
          required
        />
      </Field>
    </Form>
  );
}
export function MoveInForm({
  unit,
  onSaved,
}: {
  unit: Unit;
  onSaved: () => Promise<void>;
}) {
  return (
    <Form
      label={ui.addTenant}
      onSubmit={async (f) => {
        await rpc("move_in", {
          p_unit: unit.id,
          p_name: f.get("name"),
          p_phone: f.get("phone"),
          p_email: f.get("email"),
          p_start: f.get("start"),
          p_rent: Number(f.get("rent")),
          p_deposit: Number(f.get("deposit") || 0),
        });
        await onSaved();
      }}
    >
      <Field label={ui.tenantName}>
        <input name="name" required maxLength={150} autoComplete="name" />
      </Field>
      <Field label={ui.phoneNumber}>
        <input
          name="phone"
          type="tel"
          required
          pattern="\+?[0-9 \(\)\-]{7,30}"
          autoComplete="tel"
        />
      </Field>
      <Field label={ui.emailOptional}>
        <input name="email" type="email" autoComplete="email" />
      </Field>
      <Field label={ui.moveInDate}>
        <input
          name="start"
          type="date"
          required
          min="2000-01-01"
          max={istToday()}
          defaultValue={istToday()}
        />
      </Field>
      <div className="form-row">
        <Field label={ui.monthlyRent}>
          <input
            name="rent"
            type="number"
            min="0"
            max="10000000"
            step="1"
            required
            defaultValue={unit.allotted_rent}
          />
        </Field>
        <Field label={ui.depositOptional}>
          <input
            name="deposit"
            type="number"
            min="0"
            max="10000000"
            step="1"
            defaultValue="0"
          />
        </Field>
      </div>
      <p className="muted">{ui.thisCreatesAFullRentRecordForThe}</p>
    </Form>
  );
}
export function ImportForm({
  data,
  onSaved,
}: {
  data: Data;
  onSaved: () => Promise<void>;
}) {
  const [source, setSource] = useState<string | null>(null);
  const [defaultRent, setDefaultRent] = useState("");
  const [startDate, setStartDate] = useState(istToday());
  const [rowRents, setRowRents] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [report, setReport] = useState<
    { row: number; line?: number; ok: boolean; error?: string }[] | null
  >(null);
  const preview = useMemo(() => {
    if (source === null) return { rows: [], error: "" };
    try {
      const existing = data.units.map((unit) => `${data.apartments.find((apartment) => apartment.id === unit.apartment_id)?.name}/${unit.flat_number}`);
      const rows = validateImport(source, existing, { rent: defaultRent, startDate, rowRents });
      if (rows.length > 500) throw new Error("Import at most 500 rows at a time");
      return { rows, error: "" };
    } catch (error) {
      return { rows: [], error: (error as Error).message };
    }
  }, [source, data.units, data.apartments, defaultRent, startDate, rowRents]);
  const rows = preview.rows;
  const valid = rows.filter((r) => r.row);
  async function read(file?: File) {
    if (!file || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setReport(null);
    setSource(null);
    setRowRents({});
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) throw new Error("Choose a .csv file. In Numbers, use File → Export To → CSV first.");
      if (file.size > 2_000_000) throw new Error("Use a CSV smaller than 2 MB");
      setSource(await file.text());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="form">
      <div className="import-help">
        <FileSpreadsheet size={28} />
        <p>Upload the CSV exported from Units.numbers with Apartment Name, Unit Number, Type, No. Of Residants, and Base Rent.</p>
      </div>
      <details className="csv-format">
        <summary>CSV format and examples</summary>
        <p>In Numbers, use File → Export To → CSV. The Units or Table 1 title row is accepted but optional. No. Of Residants matches the spelling in your sheet.</p>
        <pre>{unitCSVTemplate}{"Example Apartments,101,2BHK,2,13000\n,102,2BHK,2,13000\n,301,3BHK,3,17000\nAnother Apartment,101,1BHK,1,9000"}</pre>
        <p>Name each apartment on its first row, then leave its following apartment cells blank. Use types such as 1BHK, 2BHK, or 3BHK.</p>
        <p>Base Rent comes from the sheet in whole rupees. No. Of Residants is saved as the recorded headcount and does not create tenants. Confirm the vacancy tracking date below, then use Mark occupied in Units to add residents.</p>
        <p>Previous three-column sheets still accept rents in the preview. Detailed CSV files with rent, dates, and resident columns use their own values.</p>
      </details>
      <Button
        variant="secondary"
        onClick={() =>
          download(
            "rent_units.csv",
            unitCSVTemplate,
          )
        }
      >
        {ui.downloadBlankTemplate}
      </Button>
      <label className="upload">
        <Upload />
        <strong>Choose units CSV</strong>
        <span>{ui.csvUpTo2Mb}</span>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => read(e.target.files?.[0])}
          disabled={busy}
        />
      </label>
      {!report && rows.some((row) => row.needsSetup) && <fieldset disabled={busy}>
        {rows.some((row) => row.needsSetup && row.input && !("resident_count" in row.input)) && <Field label="Default monthly rent (₹)" hint="Apply a common rent to the sheet, or enter different rents for individual flats below. No amount is assumed.">
          <input type="number" min="0" max="10000000" step="1" value={defaultRent} onChange={(event) => setDefaultRent(event.target.value)} />
        </Field>}
        <Field label="Track vacancy from" hint="Applies to every flat in this sheet. For existing residents, choose a date on or before their move-in dates, then use Mark occupied after importing.">
          <input type="date" min="2000-01-01" max={istToday()} required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </Field>
      </fieldset>}
      {rows.length > 0 && !report && (
        <>
          <p>
            <strong>
              {valid.length}
              {ui.ready}
            </strong>{" "}
            · {rows.length - valid.length}
            {ui.needAttention}
          </p>
          <div className="import-preview">
            {rows.map((r) => (
              <div key={r.line} className={r.error ? "import-error" : ""}>
                <span>
                  {ui.line}
                  {r.line}
                </span>
                <strong>
                  {r.row
                    ? `${r.row.apartment_name} · ${r.row.flat_number} · ${r.row.room_type}`
                    : r.input
                      ? `${r.input.apartment_name || "Missing apartment"} · ${r.input.flat_number} · ${r.input.room_type}`
                      : r.error}
                </strong>
                {r.input && "resident_count" in r.input && <span>Recorded residents: {r.input.resident_count || "Missing"} · Base rent: {r.row ? rupees(r.row.allotted_rent) : r.input.allotted_rent || "Missing"}</span>}
                {r.needsSetup && r.input && !("resident_count" in r.input) ? <Field label={`Monthly rent (₹), line ${r.line}`}>
                  <input type="number" min="0" max="10000000" step="1" disabled={busy} value={rowRents[r.line] ?? defaultRent}
                    onChange={(event) => setRowRents((previous) => ({ ...previous, [r.line]: event.target.value }))} />
                </Field> : r.row && r.row.resident_count === undefined && <span>{rupees(r.row.allotted_rent)}</span>}
                {r.input && r.error && <p className="error">{r.error}</p>}
              </div>
            ))}
          </div>
        </>
      )}
      {report && (
        <div role="status">
          {report.filter((r) => r.ok).length}
          {ui.unitsImported}
          {report
            .filter((r) => !r.ok)
            .map((r) => (
              <p className="error" key={r.row}>
                {ui.line}
                {r.line ?? r.row}: {r.error}
              </p>
            ))}
        </div>
      )}
      {(error || preview.error) && (
        <p role="alert" className="error">
          {error || preview.error}
        </p>
      )}
      {!report ? (
        <Button
          disabled={!valid.length || busy}
          onClick={async () => {
            if (inFlight.current) return;
            inFlight.current = true;
            setBusy(true);
            setError("");
            try {
              const result = await rpc("import_units", {
                p_rows: valid.map((r) => r.row),
              });
              setReport(result.map((row: { row: number; ok: boolean; error?: string }) => ({ ...row, line: valid[row.row - 1]?.line })));
            } catch (e) {
              setError((e as Error).message);
            } finally {
              inFlight.current = false;
              setBusy(false);
            }
          }}
        >
          {busy ? "Importing…" : `Import ${valid.length || ""} valid rows`}
        </Button>
      ) : (
        <Button onClick={onSaved}>
          <Check size={18} />
          {ui.done}
        </Button>
      )}
    </div>
  );
}
// shortcut: changing the preferred time needs a cron redeploy; add a scheduler API if self-service timing becomes necessary.
export function SettingsForm({
  settings,
  onSaved,
}: {
  settings: Settings;
  onSaved: () => Promise<void>;
}) {
  return (
    <Form
      onSubmit={async (f) => {
        await rpc("save_settings", {
          p_settings: {
            id: 1,
            due_day: Number(f.get("due_day")),
            overdue_repeat_days: Number(f.get("overdue_repeat_days")),
            vacancy_repeat_days: Number(f.get("vacancy_repeat_days")),
            vacancy_repeat: f.get("vacancy_repeat") === "on",
            alert_time: f.get("alert_time"),
            email_enabled: f.get("email_enabled") === "on",
            push_enabled: f.get("push_enabled") === "on",
            telegram_enabled: f.get("telegram_enabled") === "on",
            notify_email: f.get("notify_email"),
            telegram_chat_id: f.get("telegram_chat_id"),
          },
        });
        await onSaved();
      }}
    >
      <div className="form-row">
        <Field label={ui.rentDueDay} hint={ui.appliesToNewlyCreatedRentRecords}>
          <input
            name="due_day"
            type="number"
            min="1"
            max="28"
            defaultValue={settings.due_day}
            required
          />
        </Field>
        <Field
          label={ui.preferredTimeIst}
          hint={ui.yourDeployerMustMatchTheDailyCronSchedule}
        >
          <input
            name="alert_time"
            type="time"
            defaultValue={settings.alert_time.slice(0, 5)}
            required
          />
        </Field>
      </div>
      <div className="form-row">
        <Field label={ui.overdueRepeatDays}>
          <input
            name="overdue_repeat_days"
            type="number"
            min="1"
            max="30"
            defaultValue={settings.overdue_repeat_days}
            required
          />
        </Field>
        <Field label={ui.vacancyRepeatDays}>
          <input
            name="vacancy_repeat_days"
            type="number"
            min="1"
            max="90"
            defaultValue={settings.vacancy_repeat_days}
            required
          />
        </Field>
      </div>
      <label className="check">
        <input
          type="checkbox"
          name="vacancy_repeat"
          defaultChecked={settings.vacancy_repeat}
        />
        {ui.repeatVacancyReminders}
      </label>
      <hr />
      <Field label={ui.ownerSNotificationEmail}>
        <input
          type="email"
          name="notify_email"
          defaultValue={settings.notify_email}
        />
      </Field>
      <label className="check">
        <input
          type="checkbox"
          name="email_enabled"
          defaultChecked={settings.email_enabled}
        />
        {ui.emailReminders}
      </label>
      <label className="check">
        <input
          type="checkbox"
          name="push_enabled"
          defaultChecked={settings.push_enabled}
        />
        {ui.phonePushNotifications}
      </label>
      <label className="check">
        <input
          type="checkbox"
          name="telegram_enabled"
          defaultChecked={settings.telegram_enabled}
        />
        {ui.telegramReminders}
      </label>
      <Field label={ui.ownerSTelegramChatIdOptional}>
        <input
          name="telegram_chat_id"
          defaultValue={settings.telegram_chat_id}
          pattern="-?[0-9]+"
        />
      </Field>
      <p className="muted">{ui.alertsGoToTheOwnerOnlyStartYour}</p>
    </Form>
  );
}
