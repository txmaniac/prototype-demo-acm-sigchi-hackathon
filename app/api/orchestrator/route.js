import { NextResponse } from 'next/server';
import { callMcpTool } from '../../../lib/mcp-client';

export async function POST(request) {
  try {
    const { state, recommendedQuestions, originalPrompt, localFinalPrompt } = await request.json();
    if (!state) return NextResponse.json({ error: 'state is required.' }, { status: 400 });

    // Step 4: Update Competency
    if (recommendedQuestions && Array.isArray(recommendedQuestions)) {
      for (const req of recommendedQuestions) {
        const key = req.key || req.dimension;
        // If the user answered the question (length > 5 chars), give a score of 1.0, else 0.2
        const answer = state[key] || '';
        const score = answer.trim().length > 5 ? 1.0 : 0.2;
        
        try {
          await callMcpTool('update_user_competency', { 
            user_id: 'default_user', 
            dimension: req.dimension, 
            score, 
            prompt_text: originalPrompt 
          });
        } catch (err) {
          console.error("Failed to update competency for", req.dimension, err);
        }
      }
    }

    // Step 5: Assemble Prompt
    let finalPrompt = localFinalPrompt || originalPrompt;
    try {
      const assembled = await callMcpTool('assemble_prompt', { state_dict: state });
      const assembledParsed = typeof assembled === 'string' ? JSON.parse(assembled) : (assembled?.result || assembled);
      
      if (assembledParsed?.final_prompt) {
        // Quality check: Ensure the backend model didn't just hallucinate a tiny string
        if (assembledParsed.final_prompt.length > finalPrompt.length * 0.8) {
          finalPrompt = assembledParsed.final_prompt;
        } else {
          console.warn("Backend assembled prompt is too short. Falling back to localFinalPrompt.");
        }
      }
    } catch (err) {
      console.error("Failed to assemble prompt via MCP", err);
    }

    // Step 6: Web Search? (Simple logic: if the prompt asks for news, current events, or 'search')
    if (/(news|latest|current|today|search|weather|price)/i.test(finalPrompt)) {
      try {
        const searchResult = await callMcpTool('search_web', { query: finalPrompt.substring(0, 50), max_results: 3 });
        finalPrompt += "\n\nWeb Search Results Context:\n" + (typeof searchResult === 'string' ? searchResult : JSON.stringify(searchResult));
      } catch (err) {
        console.error("Failed to search web", err);
      }
    }

    // Step 7: Chat with local model
    const result = await callMcpTool('chat_with_local_model', { message: finalPrompt });
    
    return NextResponse.json({
      text: typeof result === 'string' ? result : result?.text ?? result?.result ?? '',
      images: typeof result === 'object' ? result?.images ?? [] : [],
      finalPrompt: finalPrompt
    });

  } catch (error) {
    console.error('Orchestrator error:', error);
    return NextResponse.json({ error: 'The orchestrator failed to process the request.' }, { status: 502 });
  }
}
