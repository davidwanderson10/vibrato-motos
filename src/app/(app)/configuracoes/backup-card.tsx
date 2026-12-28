import { FileArchive, FileSpreadsheet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function BackupCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Backup / Exportação</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted">
          Baixa tudo o que está cadastrado (clientes, motos, locações, finanças, manutenções,
          documentos, investidores e cobranças Pix). Serve como cópia de segurança e para
          abrir no Excel ou Google Sheets.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/backup/csv"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-medium hover:bg-surface"
          >
            <FileArchive className="h-4 w-4" />
            Baixar .zip com CSVs
          </a>
          <a
            href="/api/backup/xlsx"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-medium hover:bg-surface"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Baixar .xlsx (uma aba por tabela)
          </a>
        </div>
      </CardContent>
    </Card>
  );
}
