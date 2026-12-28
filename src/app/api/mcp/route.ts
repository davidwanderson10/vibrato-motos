import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateAgent } from "@/lib/agente/auth";
import { TOOLS, executarTool } from "@/lib/agente/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, MCP-Session-Id, MCP-Protocol-Version, Accept",
  "Access-Control-Expose-Headers": "MCP-Session-Id, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function buildServer() {
  const server = new McpServer(
    { name: "vibrato-motos", version: "1.0.0" },
    {
      instructions:
        "Você é o agente operacional da locadora Vibrato Motos. Use as ferramentas para consultar e operar o sistema. " +
        "Antes de executar qualquer ferramenta que escreve no banco (cadastrar, registrar, marcar), descreva em uma frase " +
        "o que vai fazer e peça confirmação ao usuário. Só então chame a ferramenta com confirmado=true. Em consultas, " +
        "mostre o resultado de forma resumida em português brasileiro. " +
        "Depois de cadastrar uma manutenção, se o usuário mencionar um comprovante (nota fiscal, recibo, foto), " +
        "chame anexar_comprovante_manutencao com o id devolvido e entregue ao usuário o link gerado — ele abre no navegador " +
        "e faz o upload. O servidor não aceita arquivos diretamente via MCP.",
    },
  );

  for (const tool of TOOLS) {
    const cb = async (args: unknown, extra: unknown) => {
      const usuario = (extra as { authInfo?: { extra?: { usuario: Awaited<ReturnType<typeof authenticateAgent>> } } }).authInfo?.extra?.usuario;
      if (!usuario) {
        return {
          content: [{ type: "text" as const, text: "ERRO: contexto de usuário ausente" }],
          isError: true,
        };
      }
      const r = await executarTool(usuario, tool.name, args);
      return {
        content: [
          {
            type: "text" as const,
            text: r.ok ? JSON.stringify(r.resultado, null, 2) : `ERRO: ${r.erro}`,
          },
        ],
        isError: !r.ok,
      };
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (server.registerTool as any)(
      tool.name,
      { description: tool.description, inputSchema: tool.schema.shape },
      cb,
    );
  }
  return server;
}

async function handle(req: Request): Promise<Response> {
  let usuario;
  try {
    usuario = await authenticateAgent(req);
  } catch (e) {
    const err = e as Error & { status?: number };
    return withCors(
      new Response(JSON.stringify({ error: err.message }), {
        status: err.status ?? 500,
        headers: { "content-type": "application/json" },
      }),
    );
  }

  const server = buildServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless: cada request é independente
    enableJsonResponse: true,
  });
  // injeta usuario em cada tool via "extra"
  const originalHandle = transport.handleRequest.bind(transport);
  await server.connect(transport);
  // re-escreve handleRequest para incluir o usuario no extra context
  const resp = await originalHandle(req, {
    authInfo: {
      token: "mcp",
      clientId: usuario.id,
      scopes: [],
      extra: { usuario },
    } as unknown as never,
  });
  return withCors(resp);
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
export async function POST(req: Request) {
  return handle(req);
}
export async function GET(req: Request) {
  return handle(req);
}
export async function DELETE(req: Request) {
  return handle(req);
}
