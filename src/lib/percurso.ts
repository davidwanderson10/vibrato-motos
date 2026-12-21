// Transforma o histórico de rotas da RM em pontos, paradas e resumo do período.
// Funções puras (sem banco nem rede), para a tela de detalhe da moto.

import { dataRM } from "@/lib/rm";

export interface PontoPercurso {
  t: number; // ms
  lat: number;
  lon: number;
  vel: number;
  ign: boolean | null;
}

export interface Parada {
  inicio: number | null; // ms
  fim: number | null;
  segundos: number | null;
  segIgnicao: number | null; // parada com a moto ligada
  lat: number;
  lon: number;
  endereco: string | null;
}

export interface ResumoPercurso {
  km: number;
  segLigada: number;
  velMax: number;
  partidas: number; // vezes que a ignição foi ligada
  paradas: number;
  primeiro: number | null;
  ultimo: number | null;
}

const n = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

function tempo(item: Record<string, unknown>): number | null {
  const raw = item.devicetime_raw ?? item.data ?? item.data_hora;
  if (typeof raw === "string") {
    const d = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? new Date(raw) : dataRM(raw);
    if (d && !Number.isNaN(d.getTime())) return d.getTime();
  }
  return dataRM(typeof item.devicetime === "string" ? item.devicetime : null)?.getTime() ?? null;
}

function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const LACUNA_MAX_S = 10 * 60; // intervalo sem pontos maior que isso não conta como "ligada"
const VEL_IMPOSSIVEL = 150; // km/h entre dois pontos: salto de GPS

export function processarPercurso(historico: Record<string, unknown>[] | undefined): {
  pontos: PontoPercurso[];
  paradas: Parada[];
  resumo: ResumoPercurso;
} {
  const pontos: PontoPercurso[] = [];
  const paradas: Parada[] = [];

  for (const it of historico ?? []) {
    const lat = n(it.latitude ?? it.lat);
    const lon = n(it.longitude ?? it.lon);
    if (lat === null || lon === null || (lat === 0 && lon === 0)) continue;
    if (it.stop_start_time) {
      paradas.push({
        inicio: dataRM(String(it.stop_start_time))?.getTime() ?? null,
        fim: it.stop_end_time ? (dataRM(String(it.stop_end_time))?.getTime() ?? null) : null,
        segundos: n(it.stop_total_seconds),
        segIgnicao: n(it.stop_ignition_seconds),
        lat,
        lon,
        endereco: typeof it.address === "string" && it.address.trim() ? it.address.trim() : null,
      });
      continue;
    }
    const t = tempo(it);
    if (t === null) continue;
    const sat = n(it.device_sat_count);
    if (sat !== null && sat < 4) continue; // ponto com GPS fraco
    pontos.push({ t, lat, lon, vel: n(it.speed ?? it.velocidade) ?? 0, ign: typeof it.ignition === "boolean" ? it.ignition : null });
  }
  pontos.sort((a, b) => a.t - b.t);
  paradas.sort((a, b) => (a.inicio ?? 0) - (b.inicio ?? 0));

  let km = 0;
  let segLigada = 0;
  let velMax = 0;
  let partidas = 0;
  for (let i = 0; i < pontos.length; i++) {
    const p = pontos[i];
    velMax = Math.max(velMax, p.vel);
    if (i === 0) continue;
    const a = pontos[i - 1];
    const s = (p.t - a.t) / 1000;
    if (s <= 0) continue;
    const d = haversineKm(a, p);
    if (d / (s / 3600) <= VEL_IMPOSSIVEL) km += d;
    if (a.ign && s <= LACUNA_MAX_S) segLigada += s;
    if (a.ign === false && p.ign === true) partidas++;
  }
  if (pontos[0]?.ign === true) partidas++; // já começou ligada no período

  return {
    pontos,
    paradas,
    resumo: {
      km: Math.round(km * 10) / 10,
      segLigada: Math.round(segLigada),
      velMax: Math.round(velMax),
      partidas,
      paradas: paradas.length,
      primeiro: pontos[0]?.t ?? null,
      ultimo: pontos.at(-1)?.t ?? null,
    },
  };
}

/** 5400 → "1h30", 600 → "10 min". */
export function duracao(seg: number | null | undefined): string {
  if (seg == null) return "—";
  const m = Math.round(seg / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}
