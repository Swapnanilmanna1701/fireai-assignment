"use client";
import { useCallback, useEffect, useState, useRef } from "react";
import {
  Home,
  Building2,
  ChartNoAxesCombined,
  Settings2,
  Bell,
  Plus,
  Download,
  Upload,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CircleCheck,
  Clock3,
  CircleAlert,
  DoorOpen,
  IndianRupee,
  TrendingUp,
  ArrowUpRight,
  Phone,
  MessageCircle,
  LogOut,
  ShieldCheck,
  WifiOff,
  RefreshCw,
  Leaf,
  Wallet,
  SlidersHorizontal,
  Check,
  Mail,
  Smartphone,
} from "lucide-react";
import { useWorkspaceAuth } from "@/lib/use-workspace-auth";
import { AuthForm } from "./auth-form";
import { ProfileDialog } from "./profile-dialog";
import { MonthlyRent } from "./monthly-rent";
import { startAutoRefresh } from "@/lib/auto-refresh";
import { readPersonalDetails } from "@/lib/profile";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import {
  Field,
  Form,
  ImportForm,
  MoveInForm,
  PaymentForm,
  SettingsForm,
  UnitForm,
} from "./forms";
import { HistoryChart } from "./history-chart";
import { copy, ui } from "@/lib/copy";
import { supabase, loadData, rpc } from "@/lib/supabase";
import {
  defaultSettings,
  emptyData,
  type Data,
  type Payment,
  type RentRecord,
  type Unit,
} from "@/lib/types";
import {
  daysBetween,
  estimatedLoss,
  history,
  istToday,
  monthlyTotals,
  monthLabel,
  monthOf,
  monthEnd,
  paidFor,
  rupees,
  unitSummary,
} from "@/lib/rules";
import { download, toCSV } from "@/lib/csv";
type Tab = (typeof copy.navigation)[number];
type Modal =
  | { kind: "import" | "unit" | "setup" | "settings" | "install" | "profile" }
  | { kind: "detail" | "movein" | "moveout" | "rent"; unit: Unit }
  | { kind: "payment"; record: RentRecord; payment?: Payment }
  | { kind: "void"; payment: Payment }
  | { kind: "amount"; record: RentRecord }
  | null;
const icons = {
  Home,
  Units: Building2,
  Rent: Wallet,
  History: ChartNoAxesCombined,
  Settings: Settings2,
};
const statusIcons = {
  Paid: CircleCheck,
  Pending: Clock3,
  Overdue: CircleAlert,
  Vacant: DoorOpen,
};
function Badge({ status }: { status: keyof typeof statusIcons }) {
  const Icon = statusIcons[status];
  return (
    <span className={`badge ${status.toLowerCase()}`}>
      <Icon size={13} />
      {status}
    </span>
  );
}
function PropertyArt() {
  return (
    <svg
      viewBox="0 0 300 170"
      fill="none"
      aria-hidden="true"
      className="property-art"
    >
      <ellipse cx="153" cy="151" rx="128" ry="12" fill="#e3ece4" />
      <path
        d="M50 151V57l63-30 59 30v94"
        fill="#e2ebdf"
        stroke="#54755c"
        strokeWidth="1.5"
      />
      <path
        d="M50 57l63 25 59-25M113 82v69"
        stroke="#54755c"
        strokeWidth="1.5"
      />
      <path
        d="M143 151V88l50-23 49 23v63"
        fill="#f0f3e8"
        stroke="#54755c"
        strokeWidth="1.5"
      />
      <path
        d="M143 88l50 21 49-21M193 109v42"
        stroke="#54755c"
        strokeWidth="1.5"
      />
      {[0, 1, 2].map((y) => (
        <g key={y}>
          {[0, 1].map((x) => (
            <path
              key={x}
              d={`M${64 + x * 22} ${71 + y * 24}v13l11 4v-13z`}
              fill="#7b9b80"
            />
          ))}
        </g>
      ))}
      {[0, 1].map((y) => (
        <g key={y}>
          <path
            d={`M156 ${102 + y * 23}v12l11 4v-12zM175 ${110 + y * 23}v12l9 4v-12zM207 ${112 + y * 21}v11l10-4v-11zM225 ${105 + y * 21}v11l8-3v-11z`}
            fill="#9bb093"
          />
        </g>
      ))}
      <path d="M127 101v17l12-5V96zM149 77v16l10-4V73z" fill="#78947a" />
      <path
        d="M28 146v-35m0 19c-27-12-14-44 0-36 15-8 28 24 0 36M265 150v-26m0 9c-20-8-13-31 0-28 13-3 21 20 0 28"
        stroke="#54755c"
        fill="#b8cdb0"
        strokeWidth="1.5"
      />
      <path d="M79 141v-18l13 5v18" fill="#54755c" />
      <circle cx="230" cy="35" r="12" fill="#dce8b5" />
      <path d="M187 35h13m-8-6h13" stroke="#a9b9a6" strokeLinecap="round" />
    </svg>
  );
}
export default function BharaApp() {
  const sessionId = useRef<string | null>(null);
  const auth = useWorkspaceAuth();
  const { session } = auth;
  const accessKey = auth.status === "authorized" ? session!.user.id : null;
  sessionId.current = accessKey;
  const [storedData, setData] = useState<Data>(emptyData);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const data = accessKey && loadedFor === accessKey ? storedData : emptyData;
  const [tab, setTab] = useState<Tab>("Home");
  const [month, setMonth] = useState(monthOf(istToday()));
  const [apartment, setApartment] = useState("");
  const [status, setStatus] = useState("All");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [offline, setOffline] = useState(false);
  const [range, setRange] = useState("12");
  const [syncError, setSyncError] = useState("");
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const refreshRevision = useRef(0);
  const refreshing = useRef(false);
  const refresh = useCallback(async () => {
    const owner = sessionId.current;
    if (!owner) return;
    const request = ++refreshRevision.current;
    refreshing.current = true;
    setBusy(true);
    try {
      const fresh = await loadData();
      if (sessionId.current === owner && refreshRevision.current === request) {
        setData(fresh);
        setLoadedFor(owner);
        setSyncError("");
        setLastSynced(new Date());
      }
    } catch {
      if (sessionId.current === owner && refreshRevision.current === request) {
        setSyncError("Could not sync records. Check your connection and retry. Previously loaded records may be out of date.");
        if (navigator.onLine) void auth.refreshAccess();
      }
    } finally {
      if (refreshRevision.current === request) {
        refreshing.current = false;
        setBusy(false);
      }
    }
  }, [auth.refreshAccess]);
  useEffect(() => {
    setModal(null);
    setError("");
    setNotice("");
    setSyncError("");
    setLastSynced(null);
    setBusy(false);
    refreshing.current = false;
    if (accessKey) void refresh();
    else {
      setData(emptyData);
      setLoadedFor(null);
      setTab("Home");
      setApartment("");
      setSearch("");
      setStatus("All");
    }
    return () => { refreshRevision.current++; };
  }, [accessKey, refresh]);
  useEffect(() => {
    if (!accessKey) return;
    return startAutoRefresh(async () => {
      if (!refreshing.current) await refresh();
    });
  }, [accessKey, refresh]);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const settings = data.settings[0] ?? defaultSettings;
  const totals = monthlyTotals(data, month, apartment);
  const units = data.units.filter(
    (u) =>
      u.active &&
      (!apartment || u.apartment_id === apartment) &&
      [...data.tenancies, ...data.vacancies].some(
        (t) => t.unit_id === u.id && t.start_date <= monthEnd(month),
      ),
  );
  const summaries = units.map((u) => unitSummary(u, month, data));
  const visible = summaries.filter(
    (s) =>
      (status === "All" || s.status === status) &&
      (s.unit.flat_number + " " + (s.tenant?.full_name ?? ""))
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const allHistory = history(data, apartment);
  const chartRows =
    range === "all" ? allHistory : allHistory.slice(-Number(range));
  const overdue = summaries
    .filter((s) => s.status === "Overdue")
    .sort((a, b) => b.daysLate - a.daysLate);
  const vacancies = summaries
    .filter((s) => s.vacancy)
    .sort((a, b) => b.daysVacant - a.daysVacant);
  async function saved() {
    setModal(null);
    setNotice("Saved successfully");
    await refresh();
  }
  function open(m: Modal) {
    setModal(!supabase && m?.kind !== "install" ? { kind: "setup" } : m);
  }
  function changeMonth(delta: number) {
    const d = new Date(`${month}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + delta);
    setMonth(d.toISOString().slice(0, 10));
  }
  function exportMonth() {
    const records = data.rent_records.filter(
      (r) => r.month === month && units.some((u) => u.id === r.unit_id),
    );
    download(
      `bhara-${month.slice(0, 7)}.csv`,
      toCSV([
        ["Apartment", "Flat", "Month", "Expected", "Collected", "Due"],
        ...records.map((r) => {
          const u = data.units.find((u) => u.id === r.unit_id)!;
          const paid = paidFor(r.id, data.payments);
          return [
            data.apartments.find((a) => a.id === u.apartment_id)!.name,
            u.flat_number,
            r.month,
            r.amount_due,
            paid,
            r.amount_due - paid,
          ];
        }),
      ]),
    );
  }
  function exportPayments() {
    const records = data.rent_records.filter((r) =>
      units.some((u) => u.id === r.unit_id),
    );
    download(
      "bhara-payment-history.csv",
      toCSV([
        [
          "Apartment",
          "Flat",
          "Rent month",
          "Paid on",
          "Amount",
          "Mode",
          "Reference",
          "Note",
          "Voided at",
          "Void reason",
        ],
        ...data.payments
          .filter((p) => records.some((r) => r.id === p.rent_record_id))
          .map((p) => {
            const r = records.find((r) => r.id === p.rent_record_id)!;
            const u = units.find((u) => u.id === r.unit_id)!;
            return [
              data.apartments.find((a) => a.id === u.apartment_id)!.name,
              u.flat_number,
              r.month,
              p.paid_on,
              p.amount,
              p.mode,
              p.reference,
              p.note,
              p.voided_at,
              p.void_reason,
            ];
          }),
      ]),
    );
  }
  async function enablePush() {
    try {
      const { registerDevice } = await import("@/lib/push-client");
      await registerDevice();
      setNotice("This phone is ready for notifications.");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function testAlerts() {
    try {
      if (!supabase) throw new Error("Connect Supabase first");
      setBusy(true);
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const origin = process.env.NEXT_PUBLIC_WEB_URL ?? "";
      const response = await fetch(`${origin}/api/alerts/test`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error ?? "Could not send test alert");
      setNotice(
        `Test complete: ${result.sent} sent, ${result.failed} failed. Check the delivery log.`,
      );
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (supabase && auth.status === "checking")
    return (
      <div className="loading">
        <img src="/icon.svg" alt={ui.bhara} />
        <p>{ui.openingYourSpace}</p>
      </div>
    );
  if (supabase && auth.status !== "authorized")
    return (
      <div className="login">
        <div className="login-brand">
          <Brand />
          <div>
            <p className="eyebrow">{ui.lessChasingMoreLiving}</p>
            <h1>
              {ui.everyHome}
              <br />
              {ui.everyRupee}
              <br />
              <em>{ui.allInOnePlace}</em>
            </h1>
            <p>{ui.yourQuietCompanionForManagingRentResidentsAnd}</p>
            <PropertyArt />
          </div>
          <span>{ui.madeForTheWayYouManageYourHomes}</span>
        </div>
        <div className="login-form">
          <div className="mobile-brand">
            <Brand />
          </div>
          {auth.status === "error" && (
            <section className="auth-access" aria-label="Session verification">
              <h2>Could not verify your session</h2>
              <p className="error" role="alert">{auth.message}</p>
              <p className="muted">
                Check your connection and try again, or sign in with another
                account below.
              </p>
              <div className="button-row">
                <Button onClick={auth.refreshAccess}>Check session again</Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void auth.signOut().catch((e) => setError(e.message))
                  }
                >
                  Sign out
                </Button>
              </div>
              {error && <p role="alert" className="error">{error}</p>}
            </section>
          )}
          <AuthForm
            key={session?.user.id ?? "signed-out"}
            message={auth.status === "signed-out" ? auth.message : ""}
          />
        </div>
      </div>
    );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <div className="workspace-label">{ui.yourWorkspace}</div>
        <nav aria-label={ui.mainNavigation}>
          {copy.navigation.map((item) => {
            const Icon = icons[item];
            return (
              <button
                key={item}
                className={tab === item ? "nav-item active" : "nav-item"}
                onClick={() => {
                  setTab(item);
                  setSearch("");
                  setStatus("All");
                }}
                aria-current={tab === item ? "page" : undefined}
              >
                <Icon size={20} />
                <span>{item}</span>
                {item === "Units" && data.units.length > 0 && (
                  <small>{data.units.length}</small>
                )}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-tip">
          <div className="tip-icon">
            <Leaf size={20} />
          </div>
          <strong>{ui.aLittlePeaceOfMind}</strong>
          <p>
            {ui.rentRemindersHandled}
            <br />
            {ui.moreTimeForYourEveryday}
          </p>
          <button onClick={() => setTab("Settings")}>
            {ui.manageReminders}
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="sidebar-footer">
          <div className="avatar">
            {session?.user.email?.slice(0, 1).toUpperCase() ?? "O"}
          </div>
          <div>
            <strong>
              {ui.yourWorkspace}
            </strong>
            <span>{ui.privateSecure}</span>
          </div>
          {session && (
            <button
              aria-label={ui.signOut}
              className="icon-button"
              onClick={async () => {
                try {
                  await auth.signOut();
                } catch (error) {
                  setError((error as Error).message);
                }
              }}
            >
              <LogOut size={17} />
            </button>
          )}
        </div>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>{ui.workspace}</span>
            <ChevronRight size={14} />
            <strong>{tab}</strong>
          </div>
          <div className="mobile-brand">
            <Brand />
          </div>
          <div className="top-actions">
            <span className="today">
              {new Date(`${istToday()}T12:00:00Z`).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </span>
            <button
              className="icon-button notification-button"
              aria-label={ui.notificationSettings}
              onClick={() => setTab("Settings")}
            >
              <Bell size={20} />
            </button>
            {session && (
              <button className="avatar small profile-trigger" aria-label="My profile" onClick={() => open({ kind: "profile" })}>
                {(readPersonalDetails(session.user).fullName || session.user.email || "U").slice(0, 1).toUpperCase()}
              </button>
            )}
          </div>
        </header>
        <main>
          {offline && (
            <div className="banner warning">
              <WifiOff size={18} />
              {ui.noConnectionReconnectBeforeSavingPayments}
            </div>
          )}
          {error && (
            <div className="banner error" role="alert">
              <CircleAlert size={18} />
              <span>{error}</span>
              {session && (
                <Button variant="ghost" onClick={refresh}>
                  {ui.retry}
                </Button>
              )}
              <button
                className="icon-button"
                aria-label={ui.dismissError}
                onClick={() => setError("")}
              >
                ×
              </button>
            </div>
          )}
          {syncError && <div className="banner error" role="alert">
            <CircleAlert size={18} /><span>{syncError}</span>
            <Button variant="ghost" disabled={busy} onClick={refresh}>{ui.retry}</Button>
          </div>}
          {!supabase && (
            <div className="connection-banner">
              <span>
                <ShieldCheck size={16} />
                {ui.yourPrivateWorkspaceIsReadyToConnect}
              </span>
              <button onClick={() => setModal({ kind: "setup" })}>
                {ui.finishSetup}
                <ChevronRight size={15} />
              </button>
            </div>
          )}
          <div className={`page-heading ${tab === "Home" || tab === "Units" ? "unit-page-heading" : ""}`}>
            <div>
              <p className="eyebrow">
                {tab === "Home"
                  ? ui.aLittleClarityEveryDay
                  : tab === "Units"
                    ? ui.aPlaceForEveryHome
                    : tab === "Rent"
                      ? "MONTH BY MONTH"
                      : tab === "History"
                        ? ui.theBiggerPicture
                        : ui.makeYourselfAtHome}
              </p>
              <h1>
                {tab === "Home"
                  ? copy.homeTitle
                  : tab === "Units"
                    ? ui.yourUnitsAllTogether
                    : tab === "Rent"
                      ? "Monthly rent"
                      : tab === "History"
                        ? ui.everyMonthTellsAStory
                        : ui.yourWorkspaceYourWay}
              </h1>
              <p>
                {tab === "Home"
                  ? copy.homeSubtitle
                  : tab === "Units"
                    ? ui.residentsPaymentsAndAvailableSpacesInOnePlace
                    : tab === "Rent"
                      ? "See who has paid and whose rent is still due."
                      : tab === "History"
                        ? ui.followYourCollectionsAndKeepAClearRecord
                        : ui.simplePreferencesForALittleLessToRemember}
              </p>
            </div>
            {tab === "Home" || tab === "Units" ? (
              <div className="unit-actions">
                <Button variant="secondary" onClick={() => open({ kind: "import" })}>
                  <Upload size={18} />
                  {ui.importCsv}
                </Button>
                <Button onClick={() => open({ kind: "unit" })}>
                  <Plus size={18} />
                  {ui.addUnit}
                </Button>
              </div>
            ) : tab === "Rent" ? null : tab === "History" ? (
              <Button
                variant="secondary"
                disabled={!data.rent_records.length}
                onClick={exportMonth}
              >
                <Download size={17} />
                {ui.exportMonth}
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => setModal({ kind: "install" })}
              >
                <Smartphone size={17} />
                {ui.installBhara}
              </Button>
            )}
          </div>
          {tab !== "Settings" && (
            <div className="filterbar">
              <div className="month-picker">
                <button
                  aria-label={ui.previousMonth}
                  onClick={() => changeMonth(-1)}
                >
                  <ChevronLeft size={18} />
                </button>
                <label>
                  <span className="sr-only">{ui.selectedMonth}</span>
                  <input
                    type="month"
                    value={month.slice(0, 7)}
                    onChange={(e) =>
                      e.target.value && setMonth(e.target.value + "-01")
                    }
                  />
                </label>
                <button
                  aria-label={ui.nextMonth}
                  disabled={month >= monthOf(istToday())}
                  onClick={() => changeMonth(1)}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
              <div className="filter-right">
                <label className="select-wrap">
                  <Building2 size={16} />
                  <select
                    aria-label={ui.filterByApartment}
                    value={apartment}
                    onChange={(e) => setApartment(e.target.value)}
                  >
                    <option value="">{ui.allApartments}</option>
                    {data.apartments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} />
                </label>
                {session && (
                  <button
                    className="icon-button"
                    disabled={busy}
                    onClick={refresh}
                    aria-label={ui.refreshRecords}
                  >
                    <RefreshCw size={17} className={busy ? "spin" : ""} />
                  </button>
                )}
              </div>
            </div>
          )}
          {tab === "Rent" && <MonthlyRent
            data={data} month={month} apartmentId={apartment}
            loaded={!!accessKey && loadedFor === accessKey}
            syncStatus={offline ? "Offline — showing the last loaded records. Reconnect to sync."
              : busy ? "Syncing rent records…"
                : syncError ? "Sync paused after an error. Retrying automatically every 30 seconds."
                  : lastSynced ? `Updated ${lastSynced.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST · Syncs automatically every 30 seconds while online.`
                    : "Rent records have not loaded yet."}
            onPayment={(record) => open({ kind: "payment", record })}
          />}
          {tab === "Home" && (
            <>
              <div className="stats-grid">
                <Stat
                  icon={Wallet}
                  label={ui.rentCollected}
                  value={rupees(totals.collected)}
                  footer={`${totals.rate}% of expected rent`}
                  accent
                  rate={totals.rate}
                />
                <Stat
                  icon={IndianRupee}
                  label={ui.expectedRent}
                  value={rupees(totals.expected)}
                  footer={`${summaries.filter((s) => s.records.length).length} units with rent records`}
                />
                <Stat
                  icon={Clock3}
                  label={ui.stillToCollect}
                  value={rupees(totals.due)}
                  footer={`${overdue.length} ${overdue.length === 1 ? "unit" : "units"} overdue`}
                  warning={overdue.length > 0}
                />
                <Stat
                  icon={DoorOpen}
                  label={
                    month === monthOf(istToday())
                      ? ui.vacantRightNow
                      : ui.vacantAtMonthEnd
                  }
                  value={String(vacancies.length).padStart(2, "0")}
                  footer={`${vacancies.filter((s) => s.daysVacant > 15).length} vacant for over 15 days`}
                />
              </div>
              {!data.units.length ? (
                <section className="welcome-panel">
                  <div>
                    <span className="pill">
                      <Leaf size={14} />
                      {ui.aCalmerWayToManageRent}
                    </span>
                    <h2>{copy.emptyTitle}</h2>
                    <p>{copy.emptyDescription}</p>
                    <div className="button-row">
                      <Button onClick={() => open({ kind: "import" })}>
                        <Upload size={17} />
                        {ui.importRentSheet}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => open({ kind: "unit" })}
                      >
                        {ui.addAUnitManually}
                        <Plus size={16} />
                      </Button>
                    </div>
                    <small>
                      <ShieldCheck size={14} />
                      {ui.onlyYourRealRecordsAlwaysPrivate}
                    </small>
                  </div>
                  <PropertyArt />
                </section>
              ) : (
                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <h2>{ui.yourApartments}</h2>
                      <p>{ui.tapAUnitToRecordAPaymentOr}</p>
                    </div>
                    <Button variant="ghost" onClick={() => setTab("Units")}>
                      {ui.viewAllUnits}
                      <ChevronRight size={16} />
                    </Button>
                  </div>
                  {data.apartments
                    .filter((a) => !apartment || a.id === apartment)
                    .map((a) => (
                      <div className="apartment-group" key={a.id}>
                        <h3>
                          <Building2 size={18} />
                          {a.name}
                          <span>
                            {
                              units.filter((u) => u.apartment_id === a.id)
                                .length
                            }
                            {ui.units}
                          </span>
                        </h3>
                        <div className="unit-grid">
                          {summaries
                            .filter((s) => s.unit.apartment_id === a.id)
                            .map((s) => (
                              <UnitCard
                                key={s.unit.id}
                                summary={s}
                                onClick={() =>
                                  open({ kind: "detail", unit: s.unit })
                                }
                              />
                            ))}
                        </div>
                      </div>
                    ))}
                </section>
              )}
              <div className="dashboard-bottom">
                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <h2>{ui.rentOverTime}</h2>
                      <p>{ui.aLittlePerspectiveOnYourCollections}</p>
                    </div>
                    <Range value={range} onChange={setRange} />
                  </div>
                  <div className="legend">
                    <span>
                      <i className="expected" />
                      {ui.expected}
                    </span>
                    <span>
                      <i className="collected" />
                      {ui.collected}
                    </span>
                  </div>
                  <HistoryChart
                    rows={chartRows}
                    onMonth={(m) => {
                      setMonth(m);
                      setTab("History");
                    }}
                  />
                </section>
                <section className="panel attention-panel">
                  <div className="section-heading">
                    <div>
                      <h2>{ui.needsYourAttention}</h2>
                      <p>{ui.theThingsWorthAQuickLook}</p>
                    </div>
                    <span className="count">
                      {overdue.length +
                        vacancies.filter((s) => s.daysVacant > 15).length}
                    </span>
                  </div>
                  {!overdue.length &&
                  !vacancies.some((s) => s.daysVacant > 15) ? (
                    <div className="attention-empty">
                      <div>
                        <Check size={27} />
                      </div>
                      <h3>
                        {data.units.length
                          ? ui.allClearForNow
                          : ui.nothingToChaseYet}
                      </h3>
                      <p>
                        {data.units.length
                          ? ui.noOverdueRentOrLongVacanciesForThis
                          : ui.overdueRentAndLongVacanciesWillShowUp}
                      </p>
                    </div>
                  ) : (
                    <div className="attention-list">
                      {overdue.map((s) => (
                        <button
                          key={s.unit.id}
                          onClick={() => open({ kind: "detail", unit: s.unit })}
                        >
                          <span className="attention-icon">
                            <Clock3 size={18} />
                          </span>
                          <span>
                            <strong>
                              {s.unit.flat_number} · {s.tenant?.full_name}
                            </strong>
                            <small>
                              {s.daysLate}
                              {ui.daysLate}
                              {s.partPaid ? ui.partPaid : "Unpaid"}
                            </small>
                          </span>
                          <b>{rupees(s.balance)}</b>
                        </button>
                      ))}
                      {vacancies
                        .filter((s) => s.daysVacant > 15)
                        .map((s) => (
                          <button
                            key={s.unit.id}
                            onClick={() =>
                              open({ kind: "detail", unit: s.unit })
                            }
                          >
                            <span className="attention-icon vacant">
                              <DoorOpen size={18} />
                            </span>
                            <span>
                              <strong>
                                {ui.flat}
                                {s.unit.flat_number}
                                {ui.isVacant}
                              </strong>
                              <small>
                                {s.daysVacant}
                                {ui.daysEstLoss}
                                {rupees(
                                  estimatedLoss(
                                    s.vacancy!.rent_at_start,
                                    s.daysVacant,
                                  ),
                                )}
                              </small>
                            </span>
                            <ChevronRight size={18} />
                          </button>
                        ))}
                    </div>
                  )}
                </section>
              </div>
              <div className="gentle-note">
                <Leaf size={15} />
                <span>{ui.aClearPictureTodayALittleLessTo}</span>
              </div>
            </>
          )}
          {tab === "Units" && (
            <section className="panel">
              <div className="units-toolbar">
                <div className="status-filters">
                  {copy.statuses.map((s) => (
                    <button
                      key={s}
                      className={status === s ? "selected" : ""}
                      onClick={() => setStatus(s)}
                    >
                      {s}{" "}
                      <span>
                        {s === "All"
                          ? summaries.length
                          : summaries.filter((r) => r.status === s).length}
                      </span>
                    </button>
                  ))}
                </div>
                <label className="search">
                  <Search size={17} />
                  <input
                    placeholder={ui.findAFlatOrResident}
                    aria-label={ui.searchUnits}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </div>
              {!visible.length ? (
                <div className="empty-state">
                  <Building2 size={36} />
                  <h2>
                    {data.units.length
                      ? ui.noUnitsMatchYourSearch
                      : ui.yourHomesBelongHere}
                  </h2>
                  <p>
                    {data.units.length
                      ? ui.tryAnotherNameOrStatus
                      : ui.addYourUnitsOrBringThemInFrom}
                  </p>
                  {!data.units.length && (
                    <Button onClick={() => open({ kind: "import" })}>
                      <Upload size={17} />
                      {ui.importRentSheet}
                    </Button>
                  )}
                </div>
              ) : (
                data.apartments
                  .filter((a) =>
                    visible.some((s) => s.unit.apartment_id === a.id),
                  )
                  .map((a) => (
                    <div className="apartment-group" key={a.id}>
                      <h3>
                        <Building2 size={18} />
                        {a.name}
                      </h3>
                      <div className="unit-grid">
                        {visible
                          .filter((s) => s.unit.apartment_id === a.id)
                          .map((s) => (
                            <UnitCard
                              key={s.unit.id}
                              summary={s}
                              onClick={() =>
                                open({ kind: "detail", unit: s.unit })
                              }
                            />
                          ))}
                      </div>
                    </div>
                  ))
              )}
            </section>
          )}
          {tab === "History" && (
            <>
              <section className="panel">
                <div className="section-heading">
                  <div>
                    <h2>{ui.collectionHistory}</h2>
                    <p>{ui.rentIsCountedAgainstTheMonthItBelongs}</p>
                  </div>
                  <Range value={range} onChange={setRange} />
                </div>
                <div className="legend">
                  <span>
                    <i className="expected" />
                    {ui.expected}
                  </span>
                  <span>
                    <i className="collected" />
                    {ui.collected}
                  </span>
                </div>
                <HistoryChart rows={chartRows} onMonth={setMonth} />
              </section>
              <section className="panel history-table">
                <div className="section-heading">
                  <h2>{ui.monthByMonth}</h2>
                  <Button
                    variant="ghost"
                    disabled={!data.payments.length}
                    onClick={exportPayments}
                  >
                    <Download size={16} />
                    {ui.paymentHistoryCsv}
                  </Button>
                </div>
                {allHistory.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>{ui.month}</th>
                          <th>{ui.expected}</th>
                          <th>{ui.collected}</th>
                          <th>{ui.due}</th>
                          <th>{ui.collection}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...allHistory].reverse().map((h) => (
                          <tr
                            key={h.month}
                            className={h.month === month ? "chosen" : ""}
                          >
                            <td>
                              <button
                                onClick={() => {
                                  setMonth(h.month);
                                  setTab("Home");
                                }}
                              >
                                {monthLabel(h.month)}
                              </button>
                            </td>
                            <td>{rupees(h.expected)}</td>
                            <td className="text-green">
                              {rupees(h.collected)}
                            </td>
                            <td>{rupees(h.due)}</td>
                            <td>{h.rate}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-state compact">
                    <ChartNoAxesCombined size={30} />
                    <h3>{ui.goodRecordsStartWithTheFirstMonth}</h3>
                    <p>{ui.yourRecordedMonthsWillAppearHereNoEstimates}</p>
                  </div>
                )}
              </section>
            </>
          )}
          {tab === "Settings" && (
            <div className="settings-grid">
              {session && (
                <section className="panel" aria-label="Account">
                  <h2>Account</h2>
                  <p>{readPersonalDetails(session.user).fullName}</p>
                  <p>{session.user.email}</p>
                  <Button variant="secondary" onClick={() => open({ kind: "profile" })}>
                    Edit profile
                  </Button>{" "}
                  <Button
                    variant="secondary"
                    onClick={() => void auth.signOut().catch((e) => setError(e.message))}
                  >
                    Sign out
                  </Button>
                </section>
              )}

              <section className="panel">
                <div className="section-heading">
                  <div>
                    <h2>{ui.remindersRentRules}</h2>
                    <p>{ui.aQuietNudgeWhenItSTimeTo}</p>
                  </div>
                  <Bell size={20} />
                </div>
                <div className="setting-row">
                  <span>
                    <strong>{ui.rentDueDate}</strong>
                    <small>{ui.unpaidRentBecomesOverdueTheNextDay}</small>
                  </span>
                  <b>
                    {ui.day}
                    {settings.due_day}
                  </b>
                </div>
                <div className="setting-row">
                  <span>
                    <strong>{ui.overdueReminders}</strong>
                    <small>{ui.oneCombinedMessageForUnpaidUnits}</small>
                  </span>
                  <b>
                    {ui.every}
                    {settings.overdue_repeat_days}
                    {ui.days}
                  </b>
                </div>
                <div className="setting-row">
                  <span>
                    <strong>{ui.vacancyReminders}</strong>
                    <small>{ui.firstAlertAfter15FullVacantDays}</small>
                  </span>
                  <b>
                    {settings.vacancy_repeat
                      ? `Every ${settings.vacancy_repeat_days} days`
                      : "Once"}
                  </b>
                </div>
                <div className="channel-chips">
                  <span>
                    <Mail size={16} />
                    {ui.email}
                    {settings.email_enabled ? "on" : "off"}
                  </span>
                  <span>
                    <Smartphone size={16} />
                    {ui.push}
                    {settings.push_enabled ? "on" : "off"}
                  </span>
                </div>
                <div className="button-row">
                  <Button
                    variant="secondary"
                    onClick={() => open({ kind: "settings" })}
                  >
                    <SlidersHorizontal size={16} />
                    {ui.editPreferences}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy || !session}
                    onClick={testAlerts}
                  >
                    {ui.sendTestAlert}
                  </Button>
                </div>
              </section>
              <section className="panel">
                <div className="section-heading">
                  <div>
                    <h2>{ui.onYourPhone}</h2>
                    <p>{ui.keepYourWorkspaceClose}</p>
                  </div>
                  <Smartphone size={20} />
                </div>
                <p className="muted settings-copy">
                  {ui.installBharaOnYourHomeScreenThenEnable}
                </p>
                <div className="button-row">
                  <Button
                    variant="secondary"
                    disabled={!session}
                    onClick={enablePush}
                  >
                    {ui.enableNotifications}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setModal({ kind: "install" })}
                  >
                    {ui.installHelp}
                  </Button>
                </div>
                <div className="subtle-box">
                  <ShieldCheck size={19} />
                  <p>{ui.remindersGoToTheOwnerTenantsDoNot}</p>
                </div>
              </section>
              <section className="panel">
                <div className="section-heading">
                  <div>
                    <h2>{ui.yourRecords}</h2>
                    <p>{ui.easyToBringInEasyToTakeWith}</p>
                  </div>
                  <Download size={20} />
                </div>
                <div className="setting-row">
                  <span>
                    <strong>{ui.importUnitRecords}</strong>
                    <small>{ui.uploadYourOwnRentUnitsCsv}</small>
                  </span>
                  <Button
                    variant="secondary"
                    onClick={() => open({ kind: "import" })}
                  >
                    {ui.importCsv}
                  </Button>
                </div>
                <div className="setting-row">
                  <span>
                    <strong>{ui.fullBackup}</strong>
                    <small>{ui.downloadMonthlyAndStorePrivately}</small>
                  </span>
                  <Button
                    variant="secondary"
                    disabled={!session}
                    onClick={async () => {
                      try {
                        const fresh = await rpc("backup_data", {});
                        download(
                          `bhara-backup-${istToday()}.json`,
                          JSON.stringify(
                            {
                              version: 1,
                              exported_at: new Date().toISOString(),
                              ...fresh,
                            },
                            null,
                            2,
                          ),
                          "application/json",
                        );
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    }}
                  >
                    {ui.download}
                  </Button>
                </div>
                <div className="setting-row">
                  <span>
                    <strong>{ui.setupProgress}</strong>
                    <small>
                      {data.units.filter((u) => u.unit_type === "3BHK").length}
                      {ui.of93bhk}
                      {data.units.filter((u) => u.unit_type !== "3BHK").length}
                      {ui.of8SmallerUnits}
                    </small>
                  </span>
                  <b>
                    {data.units.length}
                    {ui.label17Units}
                  </b>
                </div>
              </section>
              <section className="panel">
                <div className="section-heading">
                  <div>
                    <h2>{ui.deliveryLog}</h2>
                    <p>
                      {data.notification_log.some((l) => l.sent_at)
                        ? `Last sent: ${new Date(data.notification_log.filter((l) => l.sent_at).sort((a, b) => b.sent_at!.localeCompare(a.sent_at!))[0].sent_at!).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`
                        : ui.noAlertsSentYet}
                    </p>
                  </div>
                  <Clock3 size={20} />
                </div>
                <div className="delivery-log">
                  {data.notification_log.length ? (
                    [...data.notification_log]
                      .sort((a, b) => b.created_at.localeCompare(a.created_at))
                      .slice(0, 15)
                      .map((l) => (
                        <div key={l.id}>
                          <strong>{l.channel}</strong>
                          <span
                            className={
                              l.status === "failed" ? "text-red" : "text-green"
                            }
                          >
                            {l.status}
                          </span>
                          <small>
                            {new Date(l.created_at).toLocaleDateString(
                              "en-IN",
                              { timeZone: "Asia/Kolkata" },
                            )}
                            {l.error ? ` · ${l.error}` : ""}
                          </small>
                        </div>
                      ))
                  ) : (
                    <div className="subtle-box">
                      <Bell size={22} />
                      <p>
                        {ui.onceConfiguredEveryDeliveryAttemptAppearsHereSend}
                      </p>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
          <footer className="page-footer">
            <span>
              {ui.bhara2}
              <span className="footer-dot">·</span>
              {ui.madeForYourPeaceOfMind}
            </span>
            <span>
              <ShieldCheck size={13} />
              {ui.yourRecordsKeptPrivate}
            </span>
          </footer>
        </main>
      </div>
      <nav className="bottom-nav" aria-label={ui.mobileNavigation}>
        {copy.navigation.map((item) => {
          const Icon = icons[item];
          return (
            <button
              key={item}
              aria-current={tab === item ? "page" : undefined}
              onClick={() => setTab(item)}
              className={tab === item ? "active" : ""}
            >
              <Icon size={21} />
              {item}
            </button>
          );
        })}
      </nav>
      {notice && (
        <div className="toast" role="status">
          <CircleCheck size={19} />
          {notice}
        </div>
      )}
      {modal?.kind === "profile" && session && supabase && (
        <ProfileDialog key={session.user.id} client={supabase} userId={session.user.id} onClose={() => setModal(null)} />
      )}
      <Dialog
        open={!!modal && modal.kind !== "profile"}
        onClose={() => setModal(null)}
        title={
          modal?.kind === "detail"
            ? `Flat ${modal.unit.flat_number}`
            : modal?.kind === "payment"
              ? modal.payment
                ? ui.correctPayment
                : ui.recordAPayment
              : modal?.kind === "import"
                ? ui.bringYourRentSheet
                : modal?.kind === "unit"
                  ? ui.addARentalUnit
                  : modal?.kind === "movein"
                    ? ui.welcomeANewTenant
                    : modal?.kind === "moveout"
                      ? ui.markTenantAsMovedOut
                      : modal?.kind === "void"
                        ? ui.voidThisPayment
                        : modal?.kind === "amount"
                          ? ui.adjustThisMonthSRent
                          : modal?.kind === "rent"
                            ? ui.changeMonthlyRent
                            : modal?.kind === "settings"
                              ? ui.remindersRentRules
                              : modal?.kind === "install"
                                ? ui.bharaOnYourHomeScreen
                                : ui.connectYourWorkspace
        }
        description={
          modal?.kind === "setup"
            ? ui.oneTimeSetupForYourPrivateRentalManager
            : modal?.kind === "payment"
              ? ui.aQuickEntryAClearRecord
              : undefined
        }
      >
        {modal?.kind === "setup" && (
          <div className="setup-content">
            <div className="setup-symbol">
              <Building2 size={32} />
            </div>
            <h3>{copy.setupTitle}</h3>
            <p>{copy.setupDescription}</p>
            <ol>
              <li>{ui.createASupabaseProjectAndApplyTheDatabase}</li>
              <li>{ui.addTheProjectUrlAndPublishableKeyTo}</li>
              <li>{ui.createTheOwnerLoginAllowItAccessThen}</li>
            </ol>
            <p className="subtle-box">
              {ui.theReadmeIncludesTheExactSetupStepsNo}
            </p>
            <Button className="full" onClick={() => setModal(null)}>
              {ui.gotIt}
            </Button>
          </div>
        )}
        {modal?.kind === "install" && (
          <div className="setup-content">
            <Smartphone size={36} />
            <h3>{ui.aHomeForYourHomes}</h3>
            <p>
              {ui.onAndroidOpenBharaInChromeTapThe}
              <strong>{ui.installApp}</strong>
              {ui.or}
              <strong>{ui.addToHomeScreen}</strong>.
            </p>
            <p>
              {ui.onIphoneOpenBharaInSafariTapShare}
              <strong>{ui.addToHomeScreen2}</strong>
              {ui.openTheInstalledAppToEnablePushNotifications}
            </p>
            <p className="muted">{ui.yourRecordsStayInYourSecureAccountYou}</p>
          </div>
        )}
        {modal?.kind === "unit" && <UnitForm data={data} onSaved={saved} />}{" "}
        {modal?.kind === "import" && <ImportForm data={data} onSaved={saved} />}{" "}
        {modal?.kind === "payment" && (
          <PaymentForm
            record={modal.record}
            payment={modal.payment}
            data={data}
            onSaved={saved}
          />
        )}{" "}
        {modal?.kind === "movein" && (
          <MoveInForm unit={modal.unit} onSaved={saved} />
        )}{" "}
        {modal?.kind === "settings" && (
          <SettingsForm settings={settings} onSaved={saved} />
        )}
        {modal?.kind === "detail" && (
          <UnitDetail
            unit={modal.unit}
            data={data}
            month={month}
            onAction={open}
          />
        )}
        {modal?.kind === "moveout" && (
          <Form
            label={ui.confirmMoveOut}
            onSubmit={async (f) => {
              await rpc("move_out", {
                p_unit: modal.unit.id,
                p_end: f.get("date"),
              });
              await saved();
            }}
          >
            <Field label={ui.moveOutDate}>
              <input
                name="date"
                type="date"
                max={istToday()}
                defaultValue={istToday()}
                required
              />
            </Field>
            <p className="muted">{ui.thisMonthSRentStaysInTheRecords}</p>
          </Form>
        )}
        {modal?.kind === "rent" && (
          <Form
            label={ui.scheduleNewRent}
            onSubmit={async (f) => {
              await rpc("schedule_rent", {
                p_unit: modal.unit.id,
                p_amount: Number(f.get("amount")),
              });
              await saved();
            }}
          >
            <Field label={ui.newMonthlyRent}>
              <input
                name="amount"
                type="number"
                min="0"
                max="10000000"
                step="1"
                defaultValue={modal.unit.next_rent ?? modal.unit.allotted_rent}
                required
              />
            </Field>
            <p className="muted">
              {ui.appliesFromNextMonthExistingRentRecordsKeep}
            </p>
          </Form>
        )}
        {modal?.kind === "amount" && (
          <Form
            label={ui.saveAdjustedRent}
            onSubmit={async (f) => {
              await rpc("edit_rent_record", {
                p_record: modal.record.id,
                p_amount: Number(f.get("amount")),
              });
              await saved();
            }}
          >
            <Field
              label={`Amount due for ${monthLabel(modal.record.month)} (₹)`}
            >
              <input
                name="amount"
                type="number"
                min={paidFor(modal.record.id, data.payments)}
                max="10000000"
                step="1"
                defaultValue={modal.record.amount_due}
                required
              />
            </Field>
            <p className="muted">{ui.thisChangesOnlyThisMonthSRecordThe}</p>
          </Form>
        )}
        {modal?.kind === "void" && (
          <Form
            label={ui.voidPayment}
            onSubmit={async (f) => {
              await rpc("void_payment", {
                p_payment: modal.payment.id,
                p_reason: f.get("reason"),
              });
              await saved();
            }}
          >
            <p>
              {ui.voidThe}
              {rupees(modal.payment.amount)}
              {ui.paymentFrom}
              {modal.payment.paid_on}
              {ui.itWillRemainInHistoryAndItsBalance}
            </p>
            <Field label={ui.reason}>
              <textarea
                name="reason"
                required
                maxLength={1000}
                placeholder={ui.whyIsThisPaymentBeingVoided}
              />
            </Field>
          </Form>
        )}
      </Dialog>
    </div>
  );
}
function Brand() {
  return (
    <div className="brand">
      <img src="/icon.svg" alt="" />
      <span>
        {ui.bhara3}
        <span className="brand-dot">.</span>
        <small>{ui.rentVacancyManager}</small>
      </span>
    </div>
  );
}
function Stat({
  icon: Icon,
  label,
  value,
  footer,
  accent = false,
  warning = false,
  rate = 0,
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
  footer: string;
  accent?: boolean;
  warning?: boolean;
  rate?: number;
}) {
  return (
    <section className={`stat ${accent ? "stat-accent" : ""}`}>
      <div className="stat-label">
        {label}
        <span className="stat-icon">
          <Icon size={18} />
        </span>
      </div>
      <strong>{value}</strong>
      {accent && (
        <div className="stat-progress">
          <span style={{ width: `${rate}%` }} />
        </div>
      )}
      <p className={warning ? "text-red" : ""}>
        {accent ? <TrendingUp size={13} /> : null}
        {footer}
      </p>
    </section>
  );
}
function Range({
  value,
  onChange,
}: {
  value: string;
  onChange: (s: string) => void;
}) {
  return (
    <label className="range">
      <span className="sr-only">{ui.chartRange}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="6">{ui.label6Months}</option>
        <option value="12">{ui.label12Months}</option>
        <option value="all">{ui.allMonths}</option>
      </select>
      <ChevronDown size={14} />
    </label>
  );
}
function UnitCard({
  summary: s,
  onClick,
}: {
  summary: ReturnType<typeof unitSummary>;
  onClick: () => void;
}) {
  return (
    <button
      className={`unit-card status-${s.status.toLowerCase()}`}
      onClick={onClick}
    >
      <div>
        <strong>{s.unit.flat_number}</strong>
        <Badge status={s.status} />
      </div>
      <p>{s.tenant?.full_name ?? ui.noResident}</p>
      <small>{s.unit.unit_type}</small>
      <div className="unit-bottom">
        <span>
          {s.records.length ? `${rupees(s.balance)} due` : ui.availableToRent}
        </span>
        {s.partPaid && <span className="part-paid">{ui.partPaid}</span>}
        {s.vacancy && s.daysVacant > 15 && (
          <span className="vacancy-flag">{ui.vacant15Days}</span>
        )}
      </div>
    </button>
  );
}
function UnitDetail({
  unit,
  data,
  month,
  onAction,
}: {
  unit: Unit;
  data: Data;
  month: string;
  onAction: (m: Modal) => void;
}) {
  const s = unitSummary(unit, monthOf(istToday()), data);
  const active = data.tenancies.find(
    (t) => t.unit_id === unit.id && !t.end_date,
  );
  const tenant = data.tenants.find((t) => t.id === active?.tenant_id);
  const records = data.rent_records
    .filter((r) => r.unit_id === unit.id)
    .sort((a, b) => b.month.localeCompare(a.month));
  const recordIds = new Set(records.map((r) => r.id));
  const payments = data.payments
    .filter((p) => recordIds.has(p.rent_record_id))
    .sort((a, b) => b.paid_on.localeCompare(a.paid_on));
  return (
    <div className="unit-detail">
      <div className="detail-summary">
        <div>
          <span className="eyebrow">
            {data.apartments.find((a) => a.id === unit.apartment_id)?.name}
          </span>
          <h3>
            {unit.unit_type} · {rupees(unit.allotted_rent)}
            {ui.month2}
          </h3>
        </div>
        <Badge status={s.status} />
      </div>
      {unit.next_rent !== null && (
        <p className="subtle-box">
          {ui.rentChangesTo}
          {rupees(unit.next_rent)}
          {ui.from}
          {monthLabel(unit.next_rent_month!)}.
        </p>
      )}
      <section>
        <h3>{tenant ? ui.currentResident : ui.currentlyVacant}</h3>
        {tenant ? (
          <>
            <strong>{tenant.full_name}</strong>
            <p className="muted">
              {ui.since}
              {active!.start_date} · {tenant.phone}
            </p>
            <div className="button-row">
              <a
                className="button button-secondary"
                href={`tel:${tenant.phone.replace(/[^+\d]/g, "")}`}
              >
                <Phone size={16} />
                {ui.call}
              </a>
              <a
                className="button button-secondary"
                href={`https://wa.me/${whatsappNumber(tenant.phone)}`}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle size={16} />
                {ui.whatsapp}
              </a>
            </div>
          </>
        ) : s.vacancy ? (
          <p>
            {ui.emptySince}
            {s.vacancy.start_date} · {s.daysVacant}
            {ui.days}
            <br />
            <span className="muted">
              {ui.estimatedRentLost}
              {rupees(estimatedLoss(s.vacancy.rent_at_start, s.daysVacant))}
            </span>
            {s.daysVacant > 15 && (
              <span className="vacancy-flag">{ui.vacant15Days}</span>
            )}
          </p>
        ) : null}
      </section>
      <div className="button-row">
        <Button
          variant="secondary"
          onClick={() =>
            onAction({ kind: active ? "moveout" : "movein", unit })
          }
        >
          {active ? ui.moveOut : ui.addTenant}
        </Button>
        <Button
          variant="ghost"
          onClick={() => onAction({ kind: "rent", unit })}
        >
          {ui.changeRent}
        </Button>
      </div>
      <section>
        <h3>{ui.rentRecords}</h3>
        {records.length ? (
          records.map((r) => {
            const paid = paidFor(r.id, data.payments);
            const t = data.tenants.find(
              (t) =>
                t.id ===
                data.tenancies.find((t) => t.id === r.tenancy_id)?.tenant_id,
            );
            return (
              <div className="record-row" key={r.id}>
                <div>
                  <strong>{monthLabel(r.month)}</strong>
                  <small>
                    {t?.full_name} · {rupees(paid)}
                    {ui.of}
                    {rupees(r.amount_due)}
                    {ui.paid}
                  </small>
                </div>
                <div className="button-row">
                  {paid < r.amount_due && (
                    <Button
                      onClick={() => onAction({ kind: "payment", record: r })}
                    >
                      {ui.pay}
                      {rupees(r.amount_due - paid)}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => onAction({ kind: "amount", record: r })}
                  >
                    {ui.adjust}
                  </Button>
                </div>
              </div>
            );
          })
        ) : (
          <p className="muted">{ui.noRentExpectedUntilATenantMovesIn}</p>
        )}
      </section>
      <section>
        <h3>{ui.paymentHistory}</h3>
        {payments.length ? (
          payments.map((p) => (
            <div
              key={p.id}
              className={`record-row ${p.voided_at ? "voided" : ""}`}
            >
              <div>
                <strong>
                  {rupees(p.amount)} · {p.mode.toUpperCase()}
                </strong>
                <small>
                  {p.paid_on} ·{" "}
                  {monthLabel(
                    records.find((r) => r.id === p.rent_record_id)!.month,
                  )}
                </small>
                {p.reference && (
                  <small>
                    {ui.reference}
                    {p.reference}
                  </small>
                )}
                {p.note && <small>{p.note}</small>}
                {p.voided_at && (
                  <small>
                    {ui.voided}
                    {p.void_reason}
                  </small>
                )}
              </div>
              {!p.voided_at && (
                <div className="button-row">
                  <Button
                    variant="ghost"
                    onClick={() =>
                      onAction({
                        kind: "payment",
                        record: records.find((r) => r.id === p.rent_record_id)!,
                        payment: p,
                      })
                    }
                  >
                    {ui.edit}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => onAction({ kind: "void", payment: p })}
                  >
                    {ui.void}
                  </Button>
                </div>
              )}
            </div>
          ))
        ) : (
          <p className="muted">{ui.noPaymentsRecordedYet}</p>
        )}
      </section>
      <details>
        <summary>{ui.tenantVacancyHistory}</summary>
        {data.tenancies
          .filter((t) => t.unit_id === unit.id)
          .map((t) => (
            <p key={t.id}>
              {data.tenants.find((x) => x.id === t.tenant_id)?.full_name}
              <br />
              <small>
                {t.start_date} — {t.end_date ?? "Present"}
                {ui.deposit}
                {rupees(t.deposit)}
              </small>
            </p>
          ))}
        {data.vacancies
          .filter((v) => v.unit_id === unit.id)
          .map((v) => (
            <p key={v.id}>
              {ui.vacant}
              {v.start_date} — {v.end_date ?? "Present"}
              <br />
              <small>
                {v.days_vacant ?? daysBetween(v.start_date, istToday())}
                {ui.daysEstimatedLoss}
                {rupees(
                  v.estimated_loss ??
                    estimatedLoss(
                      v.rent_at_start,
                      daysBetween(v.start_date, istToday()),
                    ),
                )}
              </small>
            </p>
          ))}
      </details>
      <details>
        <summary>{ui.changeHistory}</summary>
        {data.audit_log
          .filter(
            (a) =>
              a.row_id === unit.id ||
              records.some((r) => r.id === a.row_id) ||
              payments.some((p) => p.id === a.row_id) ||
              data.tenancies.some(
                (t) => t.unit_id === unit.id && t.id === a.row_id,
              ),
          )
          .sort((a, b) => b.at.localeCompare(a.at))
          .map((a) => (
            <div className="audit-row" key={a.id}>
              <strong>
                {a.action} · {a.table_name.replaceAll("_", " ")}
              </strong>
              <small>
                {new Date(a.at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}
                {ui.ist}
                {a.actor ? `User ${a.actor.slice(0, 8)}` : ui.scheduledJob}
              </small>
              <details>
                <summary>{ui.viewChange}</summary>
                <pre>
                  {JSON.stringify(
                    { before: a.before_data, after: a.after_data },
                    null,
                    2,
                  )}
                </pre>
              </details>
            </div>
          ))}
      </details>
    </div>
  );
}
function whatsappNumber(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 ? "91" + digits : digits;
}
