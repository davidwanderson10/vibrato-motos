-- AlterTable
ALTER TABLE "locadora" ADD COLUMN     "chave_pix" TEXT,
ADD COLUMN     "mora_diaria" DECIMAL(12,2) NOT NULL DEFAULT 10,
ADD COLUMN     "multa_atraso" DECIMAL(12,2) NOT NULL DEFAULT 20;

