-- AlterTable
ALTER TABLE "usuario" ADD COLUMN     "acesso_personalizado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "acessos" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "veiculo" ADD COLUMN     "dono_id" TEXT;

-- AlterTable
ALTER TABLE "cliente" ADD COLUMN     "criado_por_id" TEXT;

-- CreateTable
CREATE TABLE "investidor" (
    "id" TEXT NOT NULL,
    "locadora_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cpf_cnpj" TEXT,
    "telefone" TEXT,
    "email" TEXT,
    "observacoes" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "usuario_id" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investidor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "investidor_usuario_id_key" ON "investidor"("usuario_id");

-- CreateIndex
CREATE INDEX "investidor_locadora_id_idx" ON "investidor"("locadora_id");

-- CreateIndex
CREATE INDEX "veiculo_dono_id_idx" ON "veiculo"("dono_id");

-- AddForeignKey
ALTER TABLE "veiculo" ADD CONSTRAINT "veiculo_dono_id_fkey" FOREIGN KEY ("dono_id") REFERENCES "investidor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cliente" ADD CONSTRAINT "cliente_criado_por_id_fkey" FOREIGN KEY ("criado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investidor" ADD CONSTRAINT "investidor_locadora_id_fkey" FOREIGN KEY ("locadora_id") REFERENCES "locadora"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investidor" ADD CONSTRAINT "investidor_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Dados: cadastro de investidores a partir do que já existe
-- ---------------------------------------------------------------------------

-- 1) Cada usuário investidor vira um investidor cadastrado, ligado ao login.
INSERT INTO "investidor" ("id", "locadora_id", "nome", "email", "usuario_id")
SELECT 'invu_' || u."id", u."locadora_id", u."nome", u."email", u."id"
FROM "usuario" u
WHERE u."cargo" = 'investidor';

UPDATE "veiculo" v SET "dono_id" = i."id"
FROM "investidor" i
WHERE i."usuario_id" = v."investidor_id" AND v."dono_id" IS NULL;

-- 2) Motos de investidor só com o nome digitado: um investidor por nome (ignorando
--    maiúsculas e espaços). Nomes parecidos podem ser juntados depois na tela Investidores.
INSERT INTO "investidor" ("id", "locadora_id", "nome")
SELECT 'invp_' || md5(v."locadora_id" || '|' || lower(btrim(v."proprietario"))),
       v."locadora_id",
       min(btrim(v."proprietario"))
FROM "veiculo" v
WHERE v."propria" = false AND v."dono_id" IS NULL AND btrim(coalesce(v."proprietario", '')) <> ''
GROUP BY v."locadora_id", lower(btrim(v."proprietario"));

UPDATE "veiculo" v SET "dono_id" = 'invp_' || md5(v."locadora_id" || '|' || lower(btrim(v."proprietario")))
WHERE v."propria" = false AND v."dono_id" IS NULL AND btrim(coalesce(v."proprietario", '')) <> '';

-- O nome exibido da moto passa a ser o do investidor cadastrado.
UPDATE "veiculo" v SET "proprietario" = i."nome", "propria" = false
FROM "investidor" i
WHERE v."dono_id" = i."id";

-- 3) Permissões: investidores mantêm exatamente o que já podiam (ver as telas
--    liberadas; na Frota também editar dados limitados e documentos da moto dele).
UPDATE "usuario" SET
  "acesso_personalizado" = true,
  "acessos" = coalesce((
    SELECT array_agg(a ORDER BY a) FROM (
      SELECT p || ':ver' AS a FROM unnest("permissoes") p
      UNION SELECT 'frota:editar' WHERE 'frota' = ANY("permissoes")
    ) x
  ), ARRAY[]::TEXT[])
WHERE "cargo" = 'investidor';
