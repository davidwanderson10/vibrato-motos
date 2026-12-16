-- Baixas de Pix gravavam a hora exata do pagamento. Um Pix depois das 21h em
-- Fortaleza aparecia como "dia seguinte" (servidor em UTC). Passa a guardar só
-- o dia do pagamento em Fortaleza, ao meio-dia UTC, como as baixas manuais.
UPDATE "transacao" t
SET "data_pagamento" = ((t."data_pagamento" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Fortaleza')::date + INTERVAL '12 hours'
WHERE t."forma_pagamento" = 'pix'
  AND t."data_pagamento" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "cobranca_pix" c
    WHERE c."status" = 'paga' AND c."paga_em" = t."data_pagamento"
  );

-- Lançamento avulso de Pix (aluguel já baixado à mão): o vencimento também era o horário.
UPDATE "transacao" t
SET "data_vencimento" = t."data_pagamento"
WHERE t."forma_pagamento" = 'pix'
  AND t."categoria" = 'outras_entradas'
  AND t."observacao" LIKE 'Pix Inter %já estava baixado manualmente%'
  AND t."data_vencimento" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "cobranca_pix" c WHERE c."status" = 'paga' AND c."paga_em" = t."data_vencimento");
