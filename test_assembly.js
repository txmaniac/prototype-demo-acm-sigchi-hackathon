import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';

async function test() {
  const transport = new SSEClientTransport(new URL('http://127.0.0.1:8000/sse'));
  const client = new Client({ name: 'test', version: '1.0' }, { capabilities: {} });
  await client.connect(transport);
  const result = await client.callTool({
    name: 'assemble_prompt',
    arguments: {
      state_dict: { original_prompt: "want to buy a laptop", context: "1L inr, HP, Windows" }
    }
  });
  console.log(result.content[0].text);
  await client.close();
}
test();
