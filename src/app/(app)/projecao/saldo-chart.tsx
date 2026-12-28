"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
} from "recharts";

export interface Ponto {
  dia: string; // AAAA-MM-DD
  saldo: number;
}

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const diaBR = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

export function SaldoChart({ data }: { data: Ponto[] }) {
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" vertical={false} />
          <XAxis
            dataKey="dia"
            tick={{ fontSize: 11, fill: "#6b7280" }}
            tickFormatter={diaBR}
            interval={Math.max(0, Math.floor(data.length / 10))}
            tickLine={false}
            axisLine={{ stroke: "#e5e7eb" }}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "#6b7280" }}
            tickLine={false}
            axisLine={false}
            width={78}
            tickFormatter={(v) =>
              (v as number).toLocaleString("pt-BR", {
                notation: "compact",
                style: "currency",
                currency: "BRL",
              })
            }
          />
          <Tooltip
            formatter={(v) => [brl(v as number), "Saldo"]}
            labelFormatter={(l) => diaBR(l as string)}
          />
          <ReferenceLine y={0} stroke="#ef4444" strokeDasharray="2 2" />
          <Area
            type="monotone"
            dataKey="saldo"
            stroke="#16a34a"
            fill="#16a34a"
            fillOpacity={0.15}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
