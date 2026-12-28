
-- CreateTable
CREATE TABLE "cobranca_enviada" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "locacao_id" TEXT NOT NULL,
    "dia" TEXT NOT NULL,
    "etapa" INTEGER NOT NULL,
    "enviada_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviada_por_id" TEXT,

    CONSTRAINT "cobranca_enviada_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cobranca_enviada_locadora_id_idx" ON "cobranca_enviada"("locadora_id");

-- CreateIndex
CREATE UNIQUE INDEX "cobranca_enviada_locacao_id_dia_etapa_key" ON "cobranca_enviada"("locacao_id", "dia", "etapa");

-- AddForeignKey
ALTER TABLE "cobranca_enviada" ADD CONSTRAINT "cobranca_enviada_locacao_id_fkey" FOREIGN KEY ("locacao_id") REFERENCES "locacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

