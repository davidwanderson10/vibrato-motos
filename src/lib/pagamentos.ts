import { addDays, addMonths, subDays, subMonths } from "date-fns";

export type Frequencia = "diario" | "semanal" | "quinzenal" | "mensal";

/** Avança uma data conforme a frequência de pagamento. */
export function proximaData(d: Date, freq: Frequencia): Date {
  switch (freq) {
    case "diario":
      return addDays(d, 1);
    case "semanal":
      return addDays(d, 7);
    case "quinzenal":
      return addDays(d, 15);
    case "mensal":
      return addMonths(d, 1);
  }
}

/** Quantos pagamentos, em média, cabem em um mês (para projeção mensal). */
export function pagamentosPorMes(freq: Frequencia): number {
  switch (freq) {
    case "diario":
      return 30;
    case "semanal":
      return 30 / 7;
    case "quinzenal":
      return 2;
    case "mensal":
      return 1;
  }
}

/**
 * Gera as datas de vencimento esperadas de uma locação dentro de [inicio, fim].
 * `primeiraData` é a data do primeiro pagamento esperado.
 */
export function datasVencimento(
  primeiraData: Date,
  freq: Frequencia,
  inicio: Date,
  fim: Date,
  cap = 1000,
): Date[] {
  const out: Date[] = [];
  let d = new Date(primeiraData);
  // avança até entrar na janela
  let guard = 0;
  while (d < inicio && guard < cap) {
    d = proximaData(d, freq);
    guard++;
  }
  while (d <= fim && out.length < cap) {
    out.push(new Date(d));
    d = proximaData(d, freq);
  }
  return out;
}

/** Chave dd/mm/aaaa para comparar/deduplicar datas ignorando hora. */
export function chaveDia(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

/** Volta uma data conforme a frequência de pagamento. */
export function dataAnterior(d: Date, freq: Frequencia): Date {
  switch (freq) {
    case "diario":
      return subDays(d, 1);
    case "semanal":
      return subDays(d, 7);
    case "quinzenal":
      return subDays(d, 15);
    case "mensal":
      return subMonths(d, 1);
  }
}

/** Meia distância entre dois vencimentos, em dias (tolerância para achar um lançamento). */
export function toleranciaDias(freq: Frequencia): number {
  return { diario: 0, semanal: 3, quinzenal: 7, mensal: 14 }[freq];
}

/** Meia-noite local do dia (como o Checklist grava o vencimento). */
export function inicioDoDia(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Último instante em que uma locação encerrada ainda gera aluguel: o fim do dia
 * anterior à devolução. A semana é paga adiantada, então o vencimento do próprio
 * dia da devolução já seria da semana seguinte e não é cobrado.
 */
export function fimDasCobrancas(dataEncerramento: Date): Date {
  return new Date(inicioDoDia(dataEncerramento).getTime() - 1);
}

/** Primeiro dia (aaaa-mm-dd) que não é mais cobrado: o dia da devolução. */
export function diaDevolucao(dataEncerramento: Date): string {
  return chaveDia(dataEncerramento);
}

/**
 * Todos os vencimentos de uma locação desde o início até antes de `ate`:
 * o 1º no dia do início (pago no ato) e os seguintes na mesma sequência
 * que o Checklist usa (ancorada no "próximo pagamento").
 */
export function vencimentosDesdeInicio(
  dataInicio: Date,
  ancora: Date | null,
  freq: Frequencia,
  ate: Date,
): Date[] {
  const inicio = inicioDoDia(dataInicio);
  let d = inicioDoDia(ancora ?? dataInicio);
  let guard = 0;
  while (d > inicio && guard++ < 2000) d = dataAnterior(d, freq);
  if (d < inicio) d = proximaData(d, freq); // primeiro da sequência dentro da locação
  const out: Date[] = [];
  if (chaveDia(d) !== chaveDia(inicio)) out.push(inicio);
  while (d < ate && out.length < 2000) {
    out.push(d);
    d = inicioDoDia(proximaData(d, freq));
  }
  return out.filter((x) => x < ate);
}
