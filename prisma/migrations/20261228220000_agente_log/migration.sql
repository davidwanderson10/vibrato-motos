-- CreateTable
CREATE TABLE "agente_log" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "usuario_id" TEXT,
    "ferramenta" TEXT NOT NULL,
    "argumentos" JSONB NOT NULL,
    "resultado" TEXT,
    "erro" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'claude-mcp',
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agente_log_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "agente_log_locadora_id_criado_em_idx" ON "agente_log"("locadora_id", "criado_em");
-- CreateIndex
CREATE INDEX "agente_log_ferramenta_idx" ON "agente_log"("ferramenta");
