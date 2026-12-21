-- CreateTable
CREATE TABLE "rastreio_dia" (
    "veiculo_id" TEXT NOT NULL,
    "dia" DATE NOT NULL,
    "km" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "seg_ligada" INTEGER NOT NULL DEFAULT 0,
    "vel_max" INTEGER NOT NULL DEFAULT 0,
    "partidas" INTEGER NOT NULL DEFAULT 0,
    "paradas" INTEGER NOT NULL DEFAULT 0,
    "completo" BOOLEAN NOT NULL DEFAULT false,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rastreio_dia_pkey" PRIMARY KEY ("veiculo_id","dia")
);

-- CreateIndex
CREATE INDEX "rastreio_dia_dia_idx" ON "rastreio_dia"("dia");

-- AddForeignKey
ALTER TABLE "rastreio_dia" ADD CONSTRAINT "rastreio_dia_veiculo_id_fkey" FOREIGN KEY ("veiculo_id") REFERENCES "veiculo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

