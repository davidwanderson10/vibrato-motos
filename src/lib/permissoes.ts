// Controle de acesso por tela e ação, e escopo de dados.
//
// - Admin: tudo.
// - Equipe (sócio, diretor, gerente, operador) sem acesso personalizado: tudo, menos Usuários.
// - Equipe com acesso personalizado: só as telas/ações marcadas; vê os dados de todos.
// - Investidor: só as telas/ações marcadas, e só os dados das motos dele.

export type Screen =
  | "dashboard"
  | "locacoes"
  | "frota"
  | "rastreamento"
  | "checklist"
  | "vencimentos"
  | "financas"
  | "manutencoes"
  | "clientes"
  | "documentos"
  | "investidores"
  | "usuarios"
  | "configuracoes";

export type Acao = "ver" | "criar" | "editar" | "excluir";

export const ACAO_LABEL: Record<Acao, string> = {
  ver: "Ver",
  criar: "Criar",
  editar: "Editar",
  excluir: "Excluir",
};

export interface TelaConfig {
  tela: Screen;
  label: string;
  /** Ações que fazem sentido nesta tela. */
  acoes: Acao[];
  /** O que cada ação permite, para explicar na tela de usuários. */
  dica?: Partial<Record<Acao, string>>;
  /** Pode ser liberada para investidor? */
  investidor: boolean;
  /** Ações permitidas a investidor, se diferentes de `acoes`. */
  acoesInvestidor?: Acao[];
}

/** Telas configuráveis, na ordem em que aparecem na tela de usuários. */
export const TELAS_CONFIG: TelaConfig[] = [
  { tela: "dashboard", label: "Dashboard", acoes: ["ver"], investidor: true },
  {
    tela: "locacoes",
    label: "Locações",
    acoes: ["ver", "criar", "editar"],
    dica: { editar: "Editar, encerrar, gerar contrato, registrar pagamentos" },
    investidor: true,
  },
  {
    tela: "frota",
    label: "Frota",
    acoes: ["ver", "criar", "editar", "excluir"],
    dica: { editar: "Investidor: km, FIPE, observações e documentos da moto" },
    investidor: true,
    acoesInvestidor: ["ver", "editar"],
  },
  { tela: "rastreamento", label: "Rastreamento", acoes: ["ver"], investidor: true },
  {
    tela: "checklist",
    label: "Checklist",
    acoes: ["ver", "criar", "editar", "excluir"],
    dica: { criar: "Cadastrar despesas fixas", editar: "Dar baixa em aluguéis e despesas", excluir: "Apagar despesas fixas" },
    investidor: true,
    acoesInvestidor: ["ver", "editar"],
  },
  {
    tela: "vencimentos",
    label: "Licenciamento e IPVA",
    acoes: ["ver", "editar"],
    dica: { editar: "Marcar como pago e cadastrar o calendário do Detran" },
    investidor: true,
  },
  { tela: "financas", label: "Finanças", acoes: ["ver", "criar", "editar", "excluir"], investidor: true },
  { tela: "manutencoes", label: "Manutenções", acoes: ["ver", "criar", "editar", "excluir"], investidor: true },
  {
    tela: "clientes",
    label: "Clientes",
    acoes: ["ver", "criar", "editar"],
    dica: { editar: "Inclui documentos, acesso ao portal e marcar ex-cliente" },
    investidor: true,
  },
  {
    tela: "documentos",
    label: "Documentos",
    acoes: ["ver", "criar", "editar", "excluir"],
    dica: { criar: "Enviar arquivos", editar: "Compartilhar com o locatário" },
    investidor: true,
  },
  { tela: "investidores", label: "Investidores", acoes: ["ver", "criar", "editar", "excluir"], investidor: false },
];

const CONFIG = new Map(TELAS_CONFIG.map((t) => [t.tela, t]));

/** Ações disponíveis na tela para este tipo de usuário. */
export function acoesDaTela(cfg: TelaConfig, investidor: boolean): Acao[] {
  return investidor ? (cfg.acoesInvestidor ?? cfg.acoes) : cfg.acoes;
}

/** (Compatibilidade) telas que podem ser liberadas para investidor. */
export const INVESTIDOR_TELAS: Screen[] = TELAS_CONFIG.filter((t) => t.investidor).map((t) => t.tela);

export interface UsuarioLike {
  id: string;
  cargo: string;
  acessos: string[];
  acessoPersonalizado: boolean;
}

export function isInvestidor(u: Pick<UsuarioLike, "cargo">): boolean {
  return u.cargo === "investidor";
}

export function isAdmin(u: Pick<UsuarioLike, "cargo">): boolean {
  return u.cargo === "admin";
}

/** Acesso total (admin, ou equipe sem acesso personalizado)? */
export function acessoTotal(u: UsuarioLike): boolean {
  return isAdmin(u) || (!isInvestidor(u) && !u.acessoPersonalizado);
}

/** Pode fazer `acao` na tela? */
export function pode(u: UsuarioLike, tela: Screen, acao: Acao = "ver"): boolean {
  if (isAdmin(u)) return true;
  if (tela === "usuarios") return false;
  if (tela === "configuracoes") return acao === "ver"; // todos veem o próprio perfil
  if (isInvestidor(u)) {
    const cfg = CONFIG.get(tela);
    if (!cfg?.investidor || !acoesDaTela(cfg, true).includes(acao)) return false;
  }
  if (acessoTotal(u)) return true;
  if (!u.acessos.includes(`${tela}:ver`)) return false; // sem ver, nada mais vale
  return u.acessos.includes(`${tela}:${acao}`);
}

/** Pode acessar determinada tela? */
export function canAccess(u: UsuarioLike, screen: Screen): boolean {
  return pode(u, screen, "ver");
}

/** Pode mexer nas configurações da empresa (Inter, RM, modelos de contrato...)? */
export function podeConfigurarEmpresa(u: UsuarioLike): boolean {
  return acessoTotal(u);
}

/** Primeira rota que o usuário pode acessar (para redirecionar acessos negados). */
export function firstAllowedHref(u: UsuarioLike): string {
  if (pode(u, "dashboard")) return "/dashboard";
  const first = TELAS_CONFIG.find((t) => pode(u, t.tela));
  return first ? `/${first.tela}` : "/configuracoes";
}

/** Normaliza a lista vinda do formulário: só pares válidos, e "ver" junto de qualquer ação. */
export function normalizarAcessos(lista: string[], investidor: boolean): string[] {
  const ok = new Set<string>();
  for (const item of lista) {
    const [tela, acao] = item.split(":") as [Screen, Acao];
    const cfg = CONFIG.get(tela);
    if (!cfg || (investidor && !cfg.investidor) || !acoesDaTela(cfg, investidor).includes(acao)) continue;
    ok.add(`${tela}:${acao}`);
    ok.add(`${tela}:ver`);
  }
  return [...ok].sort();
}

// ---------------------------------------------------------------------------
// Escopo de dados: investidor só enxerga o que é das motos dele.
// (veiculo.investidorId é o login do investidor dono da moto, mantido pelo app.)
// ---------------------------------------------------------------------------

/** Filtro Prisma para veículos visíveis ao usuário. */
export function veiculoWhere(u: Pick<UsuarioLike, "id" | "cargo">): Record<string, unknown> {
  return isInvestidor(u) ? { investidorId: u.id } : {};
}

/** Filtro Prisma para entidades que têm relação com veículo (locação, transação, manutenção...). */
export function porVeiculoWhere(u: Pick<UsuarioLike, "id" | "cargo">): Record<string, unknown> {
  return isInvestidor(u) ? { veiculo: { investidorId: u.id } } : {};
}

/** Filtro Prisma para clientes: os que já alugaram moto do investidor, ou que ele cadastrou. */
export function clienteWhere(u: Pick<UsuarioLike, "id" | "cargo">): Record<string, unknown> {
  return isInvestidor(u)
    ? { OR: [{ locacoes: { some: { veiculo: { investidorId: u.id } } } }, { criadoPorId: u.id }] }
    : {};
}
