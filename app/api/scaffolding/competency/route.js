import { NextResponse } from 'next/server';
import { callMcpTool } from '../../../../lib/mcp-client';

export async function POST(request) {
  try {
    const { user_id, dimension, score, prompt_text } = await request.json();
    if (!user_id || !dimension || !Number.isFinite(Number(score)) || !prompt_text?.trim()) {
      return NextResponse.json({ error: 'A valid competency update is required.' }, { status: 400 });
    }
    return NextResponse.json(await callMcpTool('update_user_competency', {
      user_id,
      dimension,
      score: Number(score),
      prompt_text
    }));
  } catch (error) {
    console.error('Competency update error:', error);
    return NextResponse.json({ error: 'Unable to update competency.' }, { status: 502 });
  }
}
