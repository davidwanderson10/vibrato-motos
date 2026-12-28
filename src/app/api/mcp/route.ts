import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateAgent } from "@/lib/agente/auth";
import { TOOLS, executarTool } from "@/lib/agente/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function buildServer() {
  const server = new McpServer(
    { name: "vibrato-motos", version: "1.0.0" },
    {
      instructions:
        "Você é o agente operacional da locadora Vibrato Motos. Use as ferramentas para consultar e operar o sistema. " +
        "Antes de executar qualquer ferramenta que escreve no banco (cadastrar, registrar, marcar), descreva em uma frase " +
        "o que vai fazer e peça confirmação ao usuário. Só então chame a ferramenta com confirmado=true. Em consultas, " +
        "mostre o resultado de forma resumida em português brasileiro.",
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
    return new Response(JSON.stringify({ error: err.message }), {
      status: err.status ?? 500,
      headers: { "content-type": "application/json" },
    });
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
  return resp;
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
