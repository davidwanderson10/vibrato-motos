-- CreateTable
CREATE TABLE "cobranca_pix" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "locacao_id" TEXT NOT NULL,
    "dia" TEXT,
    "txid" TEXT NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "composicao" JSONB NOT NULL,
    "copia_e_cola" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ativa',
    "expira_em" TIMESTAMP(3) NOT NULL,
    "paga_em" TIMESTAMP(3),
    "end_to_end_id" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cobranca_pix_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cobranca_pix_txid_key" ON "cobranca_pix"("txid");

-- CreateIndex
CREATE INDEX "cobranca_pix_locadora_id_status_idx" ON "cobranca_pix"("locadora_id", "status");

-- CreateIndex
CREATE INDEX "cobranca_pix_locacao_id_dia_idx" ON "cobranca_pix"("locacao_id", "dia");

-- AddForeignKey
ALTER TABLE "cobranca_pix" ADD CONSTRAINT "cobranca_pix_locadora_id_fkey" FOREIGN KEY ("locadora_id") REFERENCES "locadora"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cobranca_pix" ADD CONSTRAINT "cobranca_pix_locacao_id_fkey" FOREIGN KEY ("locacao_id") REFERENCES "locacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

