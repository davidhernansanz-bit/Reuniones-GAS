import { classifyTranscript, customerContext, parseDraft, text, validDate } from '../server/classifier.js';

const maxWavBytes = 44 + 90 * 16_000 * 2;
const deepgram = 'https://api.deepgram.com/v1/listen?smart_format=true&language=es&model=nova-3';
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function decodeWav(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(maxWavBytes / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64');
  const valid = bytes.length > 44 && bytes.length <= maxWavBytes &&
    bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 16) === 'WAVEfmt ' &&
    bytes.readUInt32LE(4) === bytes.length - 8 && bytes.readUInt32LE(16) === 16 &&
    bytes.readUInt16LE(20) === 1 && bytes.readUInt16LE(22) === 1 && bytes.readUInt32LE(24) === 16_000 &&
    bytes.readUInt16LE(34) === 16 && bytes.toString('ascii', 36, 40) === 'data' &&
    bytes.readUInt32LE(40) === bytes.length - 44 && (bytes.length - 44) % 2 === 0;
  return valid ? bytes : null;
}

// Fixed MPEG-2 Layer III frames emitted by the browser worker, including encoder delay.
function decodeMp3(value) {
  const frameSize = 144;
  const maxFrames = Math.ceil(600 * 16000 / 576) + 2;
  if (typeof value !== 'string' || !value.length || value.length > maxFrames * frameSize * 4 / 3 ||
      value.length % 192 || /[^A-Za-z0-9+/]/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64');
  for (let i = 0; i < bytes.length; i += frameSize) {
    if (bytes[i] !== 255 || bytes[i + 1] !== 243 || bytes[i + 2] !== 72 || (bytes[i + 3] & 192) !== 192) return null;
  }
  return bytes;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  const supabase = process.env.VITE_SUPABASE_URL?.replace(/\/+$/, '');
  const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const deepgramKey = process.env.DEEPGRAM_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const authorization = req.headers.authorization;
  if (typeof authorization !== 'string' || !/^Bearer [\w.-]+$/.test(authorization)) {
    return res.status(401).json({ error: 'Inicia sesión con tu cuenta comercial para procesar audio.' });
  }
  if (!supabase || !publishableKey) {
    return res.status(503).json({ error: 'La conexión a Supabase de la función de voz aún no está configurada.' });
  }
  if (!deepgramKey) return res.status(503).json({ error: 'Falta configurar DEEPGRAM_API_KEY en Vercel.' });
  if (!openRouterKey) return res.status(503).json({ error: 'Falta configurar OPENROUTER_API_KEY en Vercel.' });
  const { audio, meeting_id, meeting_date, dictated_date } = req.body ?? {};
  const meetingDate = validDate(meeting_date);
  const dictatedDate = validDate(dictated_date);
  const mp3 = req.body?.format === 'mp3';
  const bytes = mp3 ? decodeMp3(audio) : decodeWav(audio);
  if (!meetingDate || !dictatedDate || (meeting_id != null && !uuidPattern.test(meeting_id)) || !bytes) {
    return res.status(400).json({ error: 'Se necesita audio válido de hasta 10 minutos y una fecha de reunión.' });
  }

  try {
    const quota = await fetch(supabase + '/rest/v1/rpc/claim_meeting_voice_usage', {
      method: 'POST',
      headers: { Authorization: authorization, apikey: publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_meeting_id: meeting_id ?? null }),
      signal: AbortSignal.timeout(8000),
    });
    if (quota.status === 401 || quota.status === 403) {
      return res.status(quota.status).json({ error: 'Tu sesión ha caducado o no tienes acceso a esta reunión.' });
    }
    if (!quota.ok) return res.status(503).json({ error: 'La función de voz requiere actualizar la base de datos de Supabase.' });
    if (await quota.json() !== true) return res.status(429).json({ error: 'Has alcanzado el límite de notas de voz por hoy.' });
  } catch {
    return res.status(503).json({ error: 'No se pudo comprobar el acceso a la reunión.' });
  }

  let transcript;
  try {
    const response = await fetch(deepgram, {
      method: 'POST',
      headers: { Authorization: 'Token ' + deepgramKey, 'Content-Type': mp3 ? 'audio/mpeg' : 'audio/wav' },
      body: bytes,
      signal: AbortSignal.timeout(50_000),
    });
    if (response.status === 401 || response.status === 403) {
      return res.status(502).json({ error: 'Deepgram rechazó la clave. Comprueba DEEPGRAM_API_KEY y sus permisos.' });
    }
    if (response.status === 402) {
      return res.status(502).json({ error: 'La cuenta de Deepgram no tiene saldo para transcribir el audio.' });
    }
    if (response.status === 429) {
      return res.status(429).json({ error: 'Deepgram está limitando las transcripciones. Espera un momento y vuelve a probar.' });
    }
    if (!response.ok) throw new Error('Deepgram returned ' + response.status);
    const result = await response.json();
    transcript = text(result.results?.channels?.[0]?.alternatives?.[0]?.transcript, 40000);
    if (!transcript) {
      return res.status(422).json({ error: 'No se detectó voz. Graba otra nota e inténtalo de nuevo.' });
    }
  } catch {
    return res.status(502).json({ error: 'Deepgram no pudo transcribir el audio. Inténtalo de nuevo.' });
  }

  try {
    const content = await classifyTranscript(openRouterKey, transcript, meetingDate, dictatedDate, customerContext(req.body.context));
    return res.status(200).json({ transcript, draft: parseDraft(content, dictatedDate, transcript) });
  } catch {
    return res.status(200).json({ transcript, draft: null, warning: 'Se transcribió el audio, pero DeepSeek no pudo clasificarlo. Revisa el resumen antes de guardar.' });
  }
}
