import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';

const MCP_SERVER_URL = process.env.MCP_SERVER_URL || 'http://127.0.0.1:8000/sse';

function parseToolResult(result) {
  if (result?.structuredContent) return result.structuredContent;

  const text = result?.content
    ?.filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n') ?? '';

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function callMcpTool(name, args) {
  const transport = new SSEClientTransport(new URL(MCP_SERVER_URL));
  const client = new Client(
    { name: 'prawns-koliwada-nextjs', version: '1.0.0' },
    { capabilities: { prompts: {}, resources: {}, tools: {} } }
  );

  try {
    await client.connect(transport);
    const result = await client.callTool({ name, arguments: args });
    if (result?.isError) {
      const message = result.content
        ?.filter((item) => item.type === 'text')
        .map((item) => item.text)
        .join('\n') || `${name} failed.`;
      throw new Error(message);
    }
    return parseToolResult(result);
  } finally {
    await client.close().catch(() => {});
  }
}
