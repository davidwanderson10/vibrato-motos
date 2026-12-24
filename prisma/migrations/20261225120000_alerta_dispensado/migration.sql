-- CreateTable
CREATE TABLE "alerta_dispensado" (
    "usuario_id" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alerta_dispensado_pkey" PRIMARY KEY ("usuario_id","chave")
);

-- CreateIndex
CREATE INDEX "alerta_dispensado_criado_em_idx" ON "alerta_dispensado"("criado_em");

-- AddForeignKey
ALTER TABLE "alerta_dispensado" ADD CONSTRAINT "alerta_dispensado_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

