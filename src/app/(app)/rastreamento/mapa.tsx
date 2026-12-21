"use client";

// Mapa da frota (Leaflet + OpenStreetMap). Carrega o Leaflet só no navegador.

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

export interface PontoMapa {
  id: string;
  placa: string;
  lat: number;
  lon: number;
  cor: string; // hex
  titulo: string; // placa + situação
  linhas: string[]; // texto do balão
  andando: boolean;
}

const FORTALEZA: [number, number] = [-3.7319, -38.5267];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function MapaFrota({ pontos, altura = 420 }: { pontos: PontoMapa[]; altura?: number }) {
  const div = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let mapa: import("leaflet").Map | null = null;
    let cancelado = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelado || !div.current) return;
      mapa = L.map(div.current, { scrollWheelZoom: false }).setView(FORTALEZA, 12);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(mapa);

      const marcas = pontos.map((p) =>
        L.circleMarker([p.lat, p.lon], {
          radius: p.andando ? 10 : 8,
          color: "#ffffff",
          weight: 2,
          fillColor: p.cor,
          fillOpacity: 0.95,
        })
          .bindTooltip(esc(p.placa), { permanent: true, direction: "top", offset: [0, -8], className: "placa-mapa" })
          .bindPopup(
            `<div style="min-width:180px"><a href="/rastreamento/${encodeURIComponent(p.id)}" style="font-weight:700">${esc(p.titulo)}</a>` +
              p.linhas.map((l) => `<div style="font-size:12px;margin-top:2px">${esc(l)}</div>`).join("") +
              `<div style="font-size:12px;margin-top:6px"><a href="https://www.google.com/maps?q=${p.lat},${p.lon}" target="_blank" rel="noopener noreferrer">Abrir no Google Maps</a></div></div>`,
          )
          .addTo(mapa!),
      );
      if (marcas.length) {
        const g = L.featureGroup(marcas);
        mapa.fitBounds(g.getBounds().pad(0.2), { maxZoom: 15 });
      }
    })();
    return () => {
      cancelado = true;
      mapa?.remove();
    };
  }, [pontos]);

  return (
    <>
      <style>{`.placa-mapa{background:#111827;color:#fff;border:0;font-size:10px;font-weight:700;padding:1px 4px;box-shadow:none}.placa-mapa:before{display:none}`}</style>
      <div ref={div} style={{ height: altura }} className="z-0 w-full overflow-hidden rounded-xl border border-border" />
    </>
  );
}
