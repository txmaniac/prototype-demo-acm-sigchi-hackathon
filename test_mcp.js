import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';

async function main() {
  const transport = new SSEClientTransport(new URL('http://127.0.0.1:8000/sse'));
  const client = new Client({ name: 'test', version: '1.0' }, { capabilities: {} });
  await client.connect(transport);
  const result = await client.callTool({ name: 'chat_with_local_model', arguments: { message: 'Hello' } });
  console.log(JSON.stringify(result, null, 2));
  await client.close();
}
main().catch(console.error);
