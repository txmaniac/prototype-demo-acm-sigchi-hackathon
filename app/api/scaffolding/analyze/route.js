import { NextResponse } from 'next/server';
import { callMcpTool } from '../../../../lib/mcp-client';

export async function POST(request) {
  try {
    const { prompt } = await request.json();
    if (!prompt?.trim()) return NextResponse.json({ error: 'prompt is required.' }, { status: 400 });
    return NextResponse.json(await callMcpTool('analyze_prompt', { prompt }));
  } catch (error) {
    console.error('Prompt analysis error:', error);
    return NextResponse.json({ error: 'Unable to analyze the prompt.' }, { status: 502 });
  }
}
