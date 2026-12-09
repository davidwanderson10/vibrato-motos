-- AlterTable
ALTER TABLE "veiculo" ADD COLUMN     "chassi" TEXT,
ADD COLUMN     "motor" TEXT;

-- AlterTable
ALTER TABLE "cliente" ADD COLUMN     "estado_civil" TEXT,
ADD COLUMN     "nacionalidade" TEXT,
ADD COLUMN     "profissao" TEXT;

-- CreateTable
CREATE TABLE "modelo_contrato" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "compra" BOOLEAN NOT NULL DEFAULT false,
    "investidor" BOOLEAN NOT NULL DEFAULT false,
    "chave" TEXT NOT NULL,
    "nome_arquivo" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "modelo_contrato_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contrato_gerado" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "locacao_id" TEXT,
    "modelo_id" TEXT,
    "documento_id" TEXT,
    "numero" TEXT NOT NULL,
    "dados" JSONB NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contrato_gerado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "modelo_contrato_locadora_id_idx" ON "modelo_contrato"("locadora_id");

-- CreateIndex
CREATE INDEX "contrato_gerado_locadora_id_idx" ON "contrato_gerado"("locadora_id");

-- CreateIndex
CREATE INDEX "contrato_gerado_locacao_id_idx" ON "contrato_gerado"("locacao_id");

-- CreateIndex
CREATE INDEX "contrato_gerado_criado_em_idx" ON "contrato_gerado"("criado_em");

-- AddForeignKey
ALTER TABLE "modelo_contrato" ADD CONSTRAINT "modelo_contrato_locadora_id_fkey" FOREIGN KEY ("locadora_id") REFERENCES "locadora"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato_gerado" ADD CONSTRAINT "contrato_gerado_locadora_id_fkey" FOREIGN KEY ("locadora_id") REFERENCES "locadora"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato_gerado" ADD CONSTRAINT "contrato_gerado_locacao_id_fkey" FOREIGN KEY ("locacao_id") REFERENCES "locacao"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato_gerado" ADD CONSTRAINT "contrato_gerado_modelo_id_fkey" FOREIGN KEY ("modelo_id") REFERENCES "modelo_contrato"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato_gerado" ADD CONSTRAINT "contrato_gerado_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "documento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

