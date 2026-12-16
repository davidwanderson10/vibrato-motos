-- Calendário de licenciamento e IPVA por final de placa
CREATE TABLE "vencimento_licenciamento" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "final" INTEGER NOT NULL,
    "vencimento" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vencimento_licenciamento_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "parcela_ipva" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "final" INTEGER NOT NULL,
    "parcela" INTEGER NOT NULL,
    "vencimento" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "parcela_ipva_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pagamento_documento" (
    "id" TEXT NOT NULL,
    "veiculo_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "parcela" INTEGER NOT NULL DEFAULT 0,
    "data_pagamento" TIMESTAMP(3) NOT NULL,
    "valor" DECIMAL(12,2),
    "transacao_id" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pagamento_documento_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "vencimento_licenciamento_locadora_id_ano_final_key" ON "vencimento_licenciamento"("locadora_id", "ano", "final");
CREATE UNIQUE INDEX "parcela_ipva_locadora_id_ano_final_parcela_key" ON "parcela_ipva"("locadora_id", "ano", "final", "parcela");
CREATE UNIQUE INDEX "pagamento_documento_veiculo_id_tipo_ano_parcela_key" ON "pagamento_documento"("veiculo_id", "tipo", "ano", "parcela");

ALTER TABLE "vencimento_licenciamento" ADD CONSTRAINT "vencimento_licenciamento_locadora_id_fkey" FOREIGN KEY ("locadora_id") REFERENCES "locadora"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "parcela_ipva" ADD CONSTRAINT "parcela_ipva_locadora_id_fkey" FOREIGN KEY ("locadora_id") REFERENCES "locadora"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pagamento_documento" ADD CONSTRAINT "pagamento_documento_veiculo_id_fkey" FOREIGN KEY ("veiculo_id") REFERENCES "veiculo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
