-- CreateTable
CREATE TABLE "tarefa_agendada" (
    "nome" TEXT NOT NULL,
    "ultima_em" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tarefa_agendada_pkey" PRIMARY KEY ("nome")
);

