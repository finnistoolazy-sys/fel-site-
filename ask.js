// netlify/functions/ask.js
//
// This runs on Netlify's servers, not in the visitor's browser - so the
// Gemini API key stays hidden. The frontend calls this at /.netlify/functions/ask
// with { query: "..." } and gets back { text, sources }.

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed.' }) };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'Server is missing GEMINI_API_KEY. Set it in Netlify site settings.' })
    };
  }

  let query = '';
  try {
    const body = JSON.parse(event.body || '{}');
    query = (body.query || '').trim();
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body.' }) };
  }

  if (!query) {
    return { statusCode: 400, body: JSON.stringify({ error: 'No query provided.' }) };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: query }] }],
        tools: [{ google_search: {} }]
      })
    });

    const data = await response.json();

    if (!response.ok) {
      const message = (data && data.error && data.error.message) || 'Gemini request failed.';
      const friendly = /quota|limit/i.test(message)
        ? 'Free daily limit reached for now - this runs on Gemini\'s free tier. Try again in a bit.'
        : message;
      return { statusCode: response.status, body: JSON.stringify({ error: friendly }) };
    }

    const candidate = data.candidates && data.candidates[0];
    const parts = (candidate && candidate.content && candidate.content.parts) || [];
    const text = parts.map((p) => p.text || '').join('').trim() || "I couldn't find an answer.";

    let sources = [];
    const chunks = candidate && candidate.groundingMetadata && candidate.groundingMetadata.groundingChunks;
    if (Array.isArray(chunks)) {
      const seen = new Set();
      sources = chunks
        .map((c) => c.web)
        .filter((w) => w && w.uri && !seen.has(w.uri) && seen.add(w.uri))
        .map((w) => ({ title: w.title || w.uri, uri: w.uri }));
    }

    return {
      statusCode: 200,
      body: JSON.stringify({ text, sources })
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Unexpected server error reaching Gemini.' }) };
  }
};
