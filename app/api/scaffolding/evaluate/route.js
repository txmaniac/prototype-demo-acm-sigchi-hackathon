import { NextResponse } from 'next/server';
import { callMcpTool } from '../../../../lib/mcp-client';

export async function POST(request) {
  try {
    const { user_id } = await request.json();
    if (!user_id) return NextResponse.json({ error: 'user_id is required.' }, { status: 400 });
    return NextResponse.json(await callMcpTool('evaluate_scaffolding_level', { user_id }));
  } catch (error) {
    console.error('Scaffolding evaluation error:', error);
    return NextResponse.json({ error: 'Unable to evaluate scaffolding level.' }, { status: 502 });
  }
}
