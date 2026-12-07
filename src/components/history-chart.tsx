"use client";
import { ui } from "@/lib/copy";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { monthLabel, rupees } from "@/lib/rules";
export function HistoryChart({
  rows,
  onMonth,
}: {
  rows: { month: string; expected: number; collected: number; due: number }[];
  onMonth: (month: string) => void;
}) {
  if (!rows.length)
    return (
      <div className="chart-empty">
        <div className="empty-bars" aria-hidden="true">
          {[35, 56, 45, 72, 60, 85, 75, 95, 88, 105, 95, 120].map((h, i) => (
            <span key={i} style={{ height: h }} />
          ))}
        </div>
        <p>{ui.yourRentalStoryStartsHere}</p>
        <span>{ui.recordedMonthsWillAppearAsYouAddYour}</span>
      </div>
    );
  return (
    <div
      className="chart"
      role="img"
      aria-label={ui.expectedAndCollectedRentByMonthExactTotals}
    >
      <ResponsiveContainer width="100%" height={250}>
        <BarChart
          data={rows}
          onClick={(state) => {
            const m = state?.activeLabel;
            if (typeof m === "string") onMonth(m);
          }}
          barGap={5}
        >
          <CartesianGrid
            strokeDasharray="3 4"
            vertical={false}
            stroke="#e6eae8"
          />
          <XAxis
            dataKey="month"
            tickFormatter={(m) => monthLabel(m).split(" ")[0].slice(0, 3)}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: "#69756f" }}
          />
          <YAxis
            tickFormatter={(n) => (n >= 1000 ? `${n / 1000}k` : String(n))}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: "#69756f" }}
            width={45}
          />
          <Tooltip
            labelFormatter={(m) => monthLabel(String(m))}
            formatter={(v) => rupees(Number(v))}
            contentStyle={{ borderRadius: 12, border: "1px solid #e6eae8" }}
          />
          <Bar
            dataKey="expected"
            name="Expected"
            fill="#d8e4dc"
            radius={[4, 4, 0, 0]}
            maxBarSize={20}
          />
          <Bar
            dataKey="collected"
            name="Collected"
            fill="#246449"
            radius={[4, 4, 0, 0]}
            maxBarSize={20}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
