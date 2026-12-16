-- AlterTable
ALTER TABLE "locacao" ADD COLUMN     "modelo_contrato_id" TEXT;

-- CreateTable
CREATE TABLE "_ModelosDaMoto" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ModelosDaMoto_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_ModelosDaMoto_B_index" ON "_ModelosDaMoto"("B");

-- AddForeignKey
ALTER TABLE "locacao" ADD CONSTRAINT "locacao_modelo_contrato_id_fkey" FOREIGN KEY ("modelo_contrato_id") REFERENCES "modelo_contrato"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ModelosDaMoto" ADD CONSTRAINT "_ModelosDaMoto_A_fkey" FOREIGN KEY ("A") REFERENCES "modelo_contrato"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ModelosDaMoto" ADD CONSTRAINT "_ModelosDaMoto_B_fkey" FOREIGN KEY ("B") REFERENCES "veiculo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

