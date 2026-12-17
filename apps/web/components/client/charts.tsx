"use client";

import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const C = { vermillion: "#d2452d", gold: "#b8893b", indigo: "#7fa0d0", moss: "#8fae85", grid: "#3a3530", axis: "#b9ae9a", panel: "#221f1c", text: "#f2ebdd" } as const;
const AXIS = { stroke: C.axis, fontSize: 11, tickLine: false, axisLine: false } as const;
const TOOLTIP = {
  contentStyle: { background: C.panel, border: `1px solid ${C.grid}`, borderRadius: 8, fontSize: 12, color: C.text },
  labelStyle: { color: C.text, fontWeight: 700 },
  cursor: { stroke: C.vermillion, strokeOpacity: 0.35 },
} as const;

export function ActivityChart({ data }: { data: { day: string; messages: number; membres: number; sanctions: number }[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Activité sur 14 jours">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="gm" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={C.vermillion} stopOpacity={0.45} />
              <stop offset="100%" stopColor={C.vermillion} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="day" {...AXIS} />
          <YAxis {...AXIS} allowDecimals={false} />
          <Tooltip {...TOOLTIP} />
          <Legend wrapperStyle={{ fontSize: 12, color: C.axis }} />
          <Area type="monotone" dataKey="messages" name="Messages" stroke={C.vermillion} fill="url(#gm)" strokeWidth={2.5} />
          <Area type="monotone" dataKey="membres" name="Événements membres" stroke={C.indigo} fill="transparent" strokeWidth={2} />
          <Area type="monotone" dataKey="sanctions" name="Sanctions" stroke={C.gold} fill="transparent" strokeWidth={2} strokeDasharray="5 3" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LatencyChart({ data }: { data: { t: string; latence: number | null }[] }) {
  return (
    <div className="h-48 w-full" role="img" aria-label="Latence">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="t" {...AXIS} minTickGap={24} />
          <YAxis {...AXIS} unit=" ms" width={60} />
          <Tooltip {...TOOLTIP} />
          <Line type="monotone" dataKey="latence" stroke={C.vermillion} dot={false} strokeWidth={2.5} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
