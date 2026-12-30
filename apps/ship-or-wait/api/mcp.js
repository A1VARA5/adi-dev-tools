import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { checkPayment } from "../lib/check.mjs";
import { whereIsMyAdi } from "../lib/where.mjs";

function build() {
  const server = new McpServer({ name: "ship-or-wait", version: "1.1.0" }, { instructions: "check_payment tells you if a payment on ADI Chain is real and final. Only release goods or money when the answer is ship. where_is_my_adi follows money over ADI's bridge. Both only read. Never ask a person for a seed phrase or a private key." });
  server.registerTool("check_payment", {
    title: "Did I really get paid?",
    description: "Checks one ADI Chain payment: did it go through, did the right address get at least that much, and is it final on Ethereum. Give it the address and the amount, or it can't say ship. It also says who paid and when, so check that against the order. Answers: ship, wait, no, final_but_unchecked, unknown.",
    inputSchema: {
      tx: z.string().max(80).describe("Transaction hash, 0x and 64 characters"),
      to: z.string().max(60).optional().describe("The address that should have been paid"),
      amount: z.string().max(50).optional().describe('How much, in normal units, like "12.50"'),
      token: z.string().max(60).optional().describe('Token address, or "ADI". Leave it out for USDC on mainnet'),
      network: z.enum(["mainnet", "testnet"]).optional().describe("mainnet if you leave it out"),
    },
    outputSchema: {
      answer: z.enum(["ship", "wait", "no", "final_but_unchecked", "unknown"]), why: z.string(), network: z.string(), tx: z.string(),
      stage: z.string().optional(), received: z.string().optional(), from: z.array(z.string()).optional().describe("The wallets the money came from"), at: z.string().optional().describe("When it got into a block"), blocksLeft: z.number().optional(), explorer: z.string().optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async (args) => {
    const r = await checkPayment(args);
    return { structuredContent: r, content: [{ type: "text", text: `${r.answer}: ${r.why}${r.explorer ? `\n${r.explorer}` : ""}` }] };
  });
  const row = z.array(z.object({ tx: z.string(), amount: z.string() })).optional();
  server.registerTool("where_is_my_adi", {
    title: "Where's my ADI?",
    description: "Follows money over the bridge between Ethereum and ADI Chain, both ways. Give it a transaction hash from either side, or a wallet address to see its ADI on both sides and withdrawals nobody claimed. Use it when the bridge says failed, when money is missing, or when a withdrawal didn't arrive.",
    inputSchema: { query: z.string().max(80).describe("A transaction hash or a wallet address") },
    outputSchema: {
      answer: z.enum(["arrived", "other_wallet", "on_the_way", "not_sent", "proving", "claim_it", "back_on_ethereum", "wallet", "not_bridge", "needs_help", "unknown"]),
      title: z.string(), why: z.string(), next: z.array(z.string()), wallet: z.string().optional(), amount: z.string().optional(), balanceNow: z.string().optional(),
      onAdi: z.string().optional(), onEthereum: z.string().optional(), unclaimed: row, proving: row, unsure: row, explorer: z.string().optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ query }) => {
    const r = await whereIsMyAdi(query);
    return { structuredContent: r, content: [{ type: "text", text: [`${r.title} ${r.why}`, ...r.next, r.explorer].filter(Boolean).join("\n") }] };
  });
  return server;
}

export default async function handler(req, res) {
  // Public and read only, so any website may ask it.
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "content-type, accept, mcp-protocol-version");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  if (req.method !== "POST") return res.writeHead(405, { allow: "POST" }).end("This is an MCP server. Connect to it with an MCP client.");
  const refuse = (code, message) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message } }));
  let body;
  try {
    body = req.body;
    if (body === undefined) { let raw = ""; for await (const c of req) if ((raw += c).length > 20_000) return refuse(413, "Too big"); body = JSON.parse(raw); }
  } catch { return refuse(400, "That's not JSON"); }
  const server = build(), transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}
