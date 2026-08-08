import { NextResponse } from 'next/server';
import { callMcpTool } from '../../../../lib/mcp-client';

export async function POST(request) {
  try {
    const { state_dict } = await request.json();
    if (!state_dict || typeof state_dict !== 'object') {
      return NextResponse.json({ error: 'state_dict is required.' }, { status: 400 });
    }
    return NextResponse.json(await callMcpTool('assemble_prompt', { state_dict }));
  } catch (error) {
    console.error('Prompt assembly error:', error);
    return NextResponse.json({ error: 'Unable to assemble the prompt.' }, { status: 502 });
  }
}
