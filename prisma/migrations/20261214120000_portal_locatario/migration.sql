-- AlterTable
ALTER TABLE "veiculo" ADD COLUMN     "crlv_chave" TEXT,
ADD COLUMN     "crlv_nome" TEXT,
ADD COLUMN     "licenciamento" TEXT;

-- AlterTable
ALTER TABLE "documento_veiculo" ADD COLUMN     "compartilhado" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "documento" ADD COLUMN     "compartilhado" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "cliente" ADD COLUMN     "portal_aceite_em" TIMESTAMP(3),
ADD COLUMN     "portal_bloqueado_ate" TIMESTAMP(3),
ADD COLUMN     "portal_falhas" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "portal_senha_hash" TEXT,
ADD COLUMN     "portal_trocar_senha" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "portal_ultimo_acesso" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "documento_cliente" ADD COLUMN     "compartilhado" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "foto_modelo" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "chave_modelo" TEXT NOT NULL,
    "marca" TEXT,
    "modelo" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "foto_modelo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "foto_modelo_locadora_id_chave_modelo_key" ON "foto_modelo"("locadora_id", "chave_modelo");

-- AddForeignKey
ALTER TABLE "foto_modelo" ADD CONSTRAINT "foto_modelo_locadora_id_fkey" FOREIGN KEY ("locadora_id") REFERENCES "locadora"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Contratos gerados e fotos da vistoria já existentes ficam visíveis ao locatário.
UPDATE "documento" SET "compartilhado" = true
WHERE "id" IN (SELECT "documento_id" FROM "contrato_gerado" WHERE "documento_id" IS NOT NULL)
   OR "descricao" = 'Foto da vistoria de entrega';
