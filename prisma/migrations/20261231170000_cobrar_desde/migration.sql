-- Data de corte para cobranças: aluguéis vencidos antes disso são ignorados.
ALTER TABLE "locadora" ADD COLUMN "cobrar_desde" DATE;
