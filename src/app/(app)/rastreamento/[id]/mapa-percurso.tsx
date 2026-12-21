"use client";

// Mapa de uma moto: trajeto do período, paradas numeradas e posição atual.

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

export interface ParadaMapa {
  n: number;
  lat: number;
  lon: number;
  texto: string;
}

const FORTALEZA: [number, number] = [-3.7319, -38.5267];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function MapaPercurso({
  trajeto,
  paradas,
  atual,
}: {
  trajeto: [number, number][];
  paradas: ParadaMapa[];
  atual: { lat: number; lon: number; cor: string; texto: string } | null;
}) {
  const div = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let mapa: import("leaflet").Map | null = null;
    let cancelado = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelado || !div.current) return;
      mapa = L.map(div.current, { scrollWheelZoom: false }).setView(atual ? [atual.lat, atual.lon] : FORTALEZA, 14);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(mapa);

      const camadas: import("leaflet").Layer[] = [];
      if (trajeto.length > 1) {
        const linha = L.polyline(trajeto, { color: "#2563eb", weight: 4, opacity: 0.85 }).addTo(mapa);
        camadas.push(linha);
        const ponto = (ll: [number, number], cor: string, txt: string) =>
          L.circleMarker(ll, { radius: 6, color: "#fff", weight: 2, fillColor: cor, fillOpacity: 1 })
            .bindTooltip(txt)
            .addTo(mapa!);
        camadas.push(ponto(trajeto[0], "#16a34a", "Início"), ponto(trajeto[trajeto.length - 1], "#111827", "Fim"));
      }
      for (const p of paradas) {
        const icone = L.divIcon({
          className: "",
          html: `<div style="background:#f59e0b;color:#111;border:2px solid #fff;border-radius:9999px;width:22px;height:22px;display:flex;align-items:center;justify-content:center;font:700 11px sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.4)">${p.n}</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        });
        camadas.push(L.marker([p.lat, p.lon], { icon: icone }).bindPopup(`<b>Parada ${p.n}</b><br/>${esc(p.texto)}`).addTo(mapa));
      }
      if (atual) {
        camadas.push(
          L.circleMarker([atual.lat, atual.lon], { radius: 10, color: "#fff", weight: 3, fillColor: atual.cor, fillOpacity: 1 })
            .bindPopup(esc(atual.texto))
            .addTo(mapa),
        );
      }
      if (camadas.length > 1) {
        const g = L.featureGroup(camadas);
        mapa.fitBounds(g.getBounds().pad(0.15), { maxZoom: 16 });
      }
    })();
    return () => {
      cancelado = true;
      mapa?.remove();
    };
  }, [trajeto, paradas, atual]);

  return <div ref={div} style={{ height: 460 }} className="z-0 w-full overflow-hidden rounded-xl border border-border" />;
}
