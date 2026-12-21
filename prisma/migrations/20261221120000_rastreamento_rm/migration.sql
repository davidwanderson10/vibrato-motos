-- AlterTable
ALTER TABLE "veiculo" ADD COLUMN     "rm_conta" INTEGER,
ADD COLUMN     "rm_veiculo_id" INTEGER;

-- CreateTable
CREATE TABLE "rastreio_status" (
    "veiculo_id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "rm_conta" INTEGER NOT NULL,
    "rm_veiculo_id" INTEGER NOT NULL,
    "imei" TEXT,
    "situacao" TEXT NOT NULL,
    "posicao_em" TIMESTAMP(3),
    "lat" DOUBLE PRECISION,
    "lon" DOUBLE PRECISION,
    "endereco" TEXT,
    "velocidade" DOUBLE PRECISION,
    "ignicao" BOOLEAN,
    "gps_valido" BOOLEAN,
    "odometro_km" DOUBLE PRECISION,
    "bruto" JSONB,
    "sincronizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rastreio_status_pkey" PRIMARY KEY ("veiculo_id")
);

-- CreateTable
CREATE TABLE "rastreio_snapshot" (
    "id" BIGSERIAL NOT NULL,
    "veiculo_id" TEXT NOT NULL,
    "odometro_km" DOUBLE PRECISION,
    "lat" DOUBLE PRECISION,
    "lon" DOUBLE PRECISION,
    "velocidade" DOUBLE PRECISION,
    "ignicao" BOOLEAN,
    "situacao" TEXT NOT NULL,
    "posicao_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rastreio_snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rastreio_execucao" (
    "id" TEXT NOT NULL,
    "rm_conta" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "erro" TEXT,
    "veiculos" INTEGER NOT NULL DEFAULT 0,
    "vinculados" INTEGER NOT NULL DEFAULT 0,
    "sem_vinculo" TEXT[],
    "origem" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rastreio_execucao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rastreio_status_locadora_id_idx" ON "rastreio_status"("locadora_id");

-- CreateIndex
CREATE INDEX "rastreio_snapshot_veiculo_id_criado_em_idx" ON "rastreio_snapshot"("veiculo_id", "criado_em");

-- CreateIndex
CREATE INDEX "rastreio_snapshot_criado_em_idx" ON "rastreio_snapshot"("criado_em");

-- CreateIndex
CREATE INDEX "rastreio_execucao_rm_conta_criado_em_idx" ON "rastreio_execucao"("rm_conta", "criado_em");

-- AddForeignKey
ALTER TABLE "rastreio_status" ADD CONSTRAINT "rastreio_status_veiculo_id_fkey" FOREIGN KEY ("veiculo_id") REFERENCES "veiculo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rastreio_snapshot" ADD CONSTRAINT "rastreio_snapshot_veiculo_id_fkey" FOREIGN KEY ("veiculo_id") REFERENCES "veiculo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

