import { NextResponse } from 'next/server';
import { callMcpTool } from '../../../lib/mcp-client';

export async function POST(request) {
  try {
    const { message } = await request.json();
    if (!message?.trim()) return NextResponse.json({ error: 'A message is required.' }, { status: 400 });

    const result = await callMcpTool('chat_with_local_model', { message });
    console.log("MCP tool result:", result);
    return NextResponse.json({
      text: typeof result === 'string' ? result : result?.text ?? result?.result ?? '',
      images: typeof result === 'object' ? result?.images ?? [] : []
    });
  } catch (error) {
    console.error('MCP chat error:', error);
    return NextResponse.json({ error: 'The model backend is unavailable.' }, { status: 502 });
  }
}
