const BASE = 'https://generativelanguage.googleapis.com/v1beta';

const SAFETY = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
];

const readStoredKey = () =>
  (localStorage.getItem('custom_gemini_key') || sessionStorage.getItem('custom_gemini_key') || '').trim();

const resolveKey = (body: any) => ((body?.customApiKey || '').trim() || readStoredKey());

const resolveModel = (body: any) =>
  (body?.customModel || localStorage.getItem('custom_gemini_model') || 'gemini-3.5-flash').trim();

const extractText = (data: any) =>
  (data?.candidates?.[0]?.content?.parts || [])
    .map((part: any) => part?.text || '')
    .filter(Boolean)
    .join('\n')
    .trim();

const extractJson = (text: string, fallback: any) => {
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
};

const apiError = (message: string, status = 500) => {
  const error: any = new Error(message);
  error.status = status;
  return error;
};

async function request(key: string, model: string, payload: any) {
  const res = await fetch(
    `${BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data?.error?.message || `Gemini error ${res.status}`;
    throw apiError(message, res.status);
  }
  return data;
}

async function generate(key: string, model: string, payload: any) {
  const candidates = Array.from(new Set([model, 'gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-flash-latest']));
  let lastError: any;
  for (const candidate of candidates) {
    try {
      return await request(key, candidate, payload);
    } catch (error: any) {
      lastError = error;
      if (![404, 429].includes(Number(error?.status))) throw error;
    }
  }
  throw lastError;
}

const requireKey = (body: any) => {
  const key = resolveKey(body);
  if (!key) throw apiError('أدخل مفتاح Gemini في "مركز القوة الذكي" أولاً.', 401);
  return key;
};

async function listModels(body: any) {
  const key = requireKey(body);
  const res = await fetch(`${BASE}/models?key=${encodeURIComponent(key)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError(data?.error?.message || 'Failed to fetch models', res.status);
  const models = (data.models || [])
    .filter((m: any) => String(m.name || '').startsWith('models/'))
    .map((m: any) => ({
      id: m.name.replace('models/', ''),
      name: m.displayName || m.name.replace('models/', ''),
      description: m.description,
      inputTokenLimit: m.inputTokenLimit,
    }));
  models.sort((a: any, b: any) => {
    if (a.id.includes('3.7') && !b.id.includes('3.7')) return -1;
    if (!a.id.includes('3.7') && b.id.includes('3.7')) return 1;
    if (a.id.includes('3.1') && !b.id.includes('3.1')) return -1;
    if (a.id.includes('pro') && !b.id.includes('pro')) return -1;
    return b.id.localeCompare(a.id);
  });
  return { models };
}

async function chat(body: any) {
  const key = requireKey(body);
  const payload = {
    systemInstruction: {
      parts: [{ text: 'أنت "الذكاء السيادي" لمنصة درع الأمة. أجب بالعربية الفصحى، بمصادر معتبرة، وبأسلوب علمي محكم ومؤدب.' }],
    },
    contents: [{ role: 'user', parts: [{ text: body.message || '' }] }],
    generationConfig: { temperature: body.temperature ?? 0.7, topP: body.topP ?? 0.95 },
    ...(body.grounding ? { tools: [{ googleSearch: {} }] } : {}),
    safetySettings: SAFETY,
  };
  const data = await generate(key, resolveModel(body), payload);
  return { text: extractText(data) };
}

async function monitor(body: any) {
  const key = requireKey(body);
  const payload = {
    systemInstruction: {
      parts: [{ text: 'أنت خبير مراقبة إعلامية وتحليل خطاب. حلّل النص بموضوعية، وبيّن المغالطات، وأعد النتيجة JSON بالحقول المطلوبة.' }],
    },
    contents: [{ role: 'user', parts: [{ text: `حلّل المحتوى التالي وأعد تقريراً:\n\n${body.content || ''}` }] }],
    generationConfig: {
      temperature: body.temperature ?? 0.7,
      topP: body.topP ?? 0.95,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          score: { type: 'INTEGER' },
          sentiment: { type: 'STRING' },
          categories: { type: 'STRING' },
          summary: { type: 'STRING' },
          recommendation: { type: 'STRING' },
        },
        required: ['score', 'sentiment', 'categories', 'summary', 'recommendation'],
      },
    },
    safetySettings: SAFETY,
  };
  const data = await generate(key, resolveModel(body), payload);
  const text = extractText(data);
  return extractJson(text, { raw: text });
}

async function inquiry(body: any) {
  const key = requireKey(body);
  const payload = {
    systemInstruction: { parts: [{ text: 'أنت خبير تحليل خطاب وردود علمية لمنصة درع الأمة.' }] },
    contents: [{ role: 'user', parts: [{ text: `المحتوى: "${body.content || ''}"\n\nالسؤال: "${body.question || ''}"` }] }],
    generationConfig: { temperature: body.temperature ?? 0.7, topP: body.topP ?? 0.95 },
    ...(body.grounding ? { tools: [{ googleSearch: {} }] } : {}),
    safetySettings: SAFETY,
  };
  const data = await generate(key, resolveModel(body), payload);
  return { text: extractText(data) };
}

async function rebuttal(body: any) {
  const key = requireKey(body);
  const now = new Date();
  const payload = {
    systemInstruction: {
      parts: [{ text: `أنت العقل الاستراتيجي والشرعي لمنصة درع الأمة. أعد رداً علمياً محكماً بالعربية الفصحى، مع فصل الوقائع عن التحليل، وجدول مصادر وروابط حقيقية. التوقيت الحالي: ${now.toISOString()}.` }],
    },
    contents: [{
      role: 'user',
      parts: [{
        text: `أعد رداً محكماً على المحتوى التالي:\n${body.content || ''}\nالمصدر: ${body.source || ''}\nالرابط: ${body.evidence || ''}\nالتصنيف: ${body.category || ''}`,
      }],
    }],
    generationConfig: { temperature: body.temperature ?? 0.2, topP: body.topP ?? 0.95 },
    tools: [{ googleSearch: {} }],
    safetySettings: SAFETY,
  };
  const data = await generate(key, resolveModel(body), payload);
  return { text: extractText(data) };
}

async function monitorSearch(body: any) {
  const key = requireKey(body);
  const now = new Date();
  const utc = now.toISOString().replace('T', ' ').substring(0, 19) + ' UTC';
  const payload = {
    systemInstruction: {
      parts: [{ text: 'أنت نظام رصد إعلامي عالمي. ابحث في الويب واجلب أحدث التهديدات الموثقة بروابط حقيقية، وأعد JSON فقط.' }],
    },
    contents: [{
      role: 'user',
      parts: [{
        text: `أجرِ مسحاً لأحدث 15 هجوماً أو شبهة خلال آخر 24 ساعة (${utc}). أعد JSON بالشكل: {"alerts":[{"id","source","content","level","time","evidence","category","sentiment","impact"}],"complexThreats":[{"id","title","description","involvedPlatforms","impactLevel","strategicAnalysis"}]}. لا تختلق أي رابط.${body.radarCustomization ? `\nتخصيص: ${body.radarCustomization}` : ''}`,
      }],
    }],
    generationConfig: { temperature: body.temperature ?? 0.7, topP: body.topP ?? 0.95 },
    tools: [{ googleSearch: {} }],
    safetySettings: SAFETY,
  };
  const data = await generate(key, resolveModel(body), payload);
  const parsed = extractJson(extractText(data), { alerts: [], complexThreats: [] });
  return { ...parsed, serverUtcTime: utc, serverTimestamp: now.getTime() };
}

async function track(body: any) {
  const key = requireKey(body);
  const now = new Date();
  const alert = body?.alert || {};
  const payload = {
    systemInstruction: {
      parts: [{ text: 'أنت خبير استخبارات رقمية و OSINT. أعد تقرير تتبع للمحتوى، مع المصادر والروابط الحقيقية، بالعربية. لا تختلق مصادر.' }],
    },
    contents: [{
      role: 'user',
      parts: [{
        text: `تتبّع المحتوى التالي:\nالمصدر: ${alert.source || 'غير محدد'}\nالمحتوى: ${alert.content || 'غير محدد'}\nالرابط: ${alert.evidence || 'غير متوفر'}\nالتاريخ: ${alert.time || now.toISOString().substring(0, 10)}`,
      }],
    }],
    generationConfig: { temperature: body.temperature ?? 0.3, topP: body.topP ?? 0.95 },
    tools: [{ googleSearch: {} }],
    safetySettings: SAFETY,
  };
  const data = await generate(key, resolveModel(body), payload);
  return { report: extractText(data) };
}

const handlers: Record<string, (body: any) => Promise<any>> = {
  '/api/health': async () => ({ status: 'ok', timestamp: new Date().toISOString() }),
  '/api/time': async () => {
    const now = new Date();
    return {
      utc: now.toISOString(),
      utcFormatted: now.toISOString().replace('T', ' ').substring(0, 19) + ' UTC',
      timestamp: now.getTime(),
    };
  },
  '/api/setallmodel': listModels,
  '/api/models': listModels,
  '/api/chat': chat,
  '/api/monitor': monitor,
  '/api/inquiry': inquiry,
  '/api/rebuttal': rebuttal,
  '/api/monitor/search': monitorSearch,
  '/api/monitor/track': track,
};

const isStaticHosting = () => /\.github\.io$/i.test(window.location.hostname);

export function installStaticApiFallback() {
  if (!isStaticHosting()) return;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!url.startsWith('/api/')) return originalFetch(input, init);

    const path = url.split('?')[0];
    const handler = handlers[path];
    if (!handler) {
      return new Response(JSON.stringify({ error: 'هذا المسار غير متاح في النسخة الثابتة.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    try {
      let body: any = {};
      if (init?.body && typeof init.body === 'string') {
        body = JSON.parse(init.body);
      }
      const data = await handler(body);
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (error: any) {
      const status = Number(error?.status) === 429 ? 429 : Number(error?.status) === 401 ? 401 : 500;
      return new Response(
        JSON.stringify({
          error: error?.message || 'فشل الاتصال بالمحرك الذكي.',
          suggestion: 'تأكد من إدخال مفتاح Gemini صالح من "مركز القوة الذكي".',
        }),
        { status, headers: { 'Content-Type': 'application/json' } },
      );
    }
  };
}
