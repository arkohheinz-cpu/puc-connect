import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_EVENTS = 5000;
const MAX_CLOCK_SKEW_SECONDS = 300;

type AttendanceEventInput = {
  external_event_id: string;
  student_number: string;
  external_session_id: string;
  event_type: 'check_in' | 'check_out';
  occurred_at: string;
  payload: Record<string, string>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

async function readBoundedBody(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Request body is required.');

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error('Request body exceeds the 2 MB limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function decodeHex(value: string): Uint8Array | null {
  if (!/^[\da-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function equalSignatures(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function sign(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
}

function requiredText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') throw new Error(`${field} must be a string.`);
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw new Error(`${field} is empty, too long, or contains control characters.`);
  }
  return normalized;
}

function validatePayload(value: unknown): {
  sourceSystem: string;
  batchId: string;
  events: AttendanceEventInput[];
} {
  if (!isRecord(value) || !Array.isArray(value.events)) throw new Error('JSON must contain sourceSystem, batchId, and events.');
  if (value.events.length < 1 || value.events.length > MAX_EVENTS) {
    throw new Error(`events must contain between 1 and ${MAX_EVENTS} items.`);
  }

  const events = value.events.map((item, index): AttendanceEventInput => {
    if (!isRecord(item)) throw new Error(`events[${index}] must be an object.`);
    const externalEventId = requiredText(item.externalEventId, `events[${index}].externalEventId`, 200);
    const studentNumber = requiredText(item.studentNumber, `events[${index}].studentNumber`, 80);
    const externalSessionId = requiredText(item.externalSessionId, `events[${index}].externalSessionId`, 160);
    if (item.eventType !== 'check_in' && item.eventType !== 'check_out') {
      throw new Error(`events[${index}].eventType must be check_in or check_out.`);
    }
    const occurredAt = requiredText(item.occurredAt, `events[${index}].occurredAt`, 64);
    if (!/(Z|[+-]\d{2}:\d{2})$/i.test(occurredAt) || !Number.isFinite(Date.parse(occurredAt))) {
      throw new Error(`events[${index}].occurredAt must be an ISO timestamp with an explicit timezone.`);
    }
    return {
      external_event_id: externalEventId,
      student_number: studentNumber,
      external_session_id: externalSessionId,
      event_type: item.eventType,
      occurred_at: new Date(occurredAt).toISOString(),
      payload: {
        externalEventId,
        studentNumber,
        externalSessionId,
        eventType: item.eventType,
        occurredAt: new Date(occurredAt).toISOString(),
      },
    };
  });

  return {
    sourceSystem: requiredText(value.sourceSystem, 'sourceSystem', 80),
    batchId: requiredText(value.batchId, 'batchId', 160),
    events,
  };
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' });

  const secrets = (Deno.env.get('ATTENDANCE_WEBHOOK_SECRETS') ?? '')
    .split(',')
    .map((secret) => secret.trim())
    .filter(Boolean);
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secrets.length || !supabaseUrl || !serviceRoleKey) {
    console.error('Attendance ingestion secrets or Supabase service configuration are missing.');
    return jsonResponse(503, { error: 'Attendance integration is not configured.' });
  }

  const timestampHeader = request.headers.get('x-attendance-timestamp') ?? '';
  const signatureHeader = request.headers.get('x-attendance-signature') ?? '';
  const timestamp = Number(timestampHeader);
  const suppliedSignature = decodeHex(signatureHeader.replace(/^sha256=/i, ''));
  if (!Number.isInteger(timestamp) || !suppliedSignature
      || Math.abs(Date.now() / 1000 - timestamp) > MAX_CLOCK_SKEW_SECONDS) {
    return jsonResponse(401, { error: 'Missing, invalid, or expired webhook signature.' });
  }

  let rawBody: string;
  try {
    rawBody = await readBoundedBody(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid request body.';
    return jsonResponse(message.includes('2 MB limit') ? 413 : 400, { error: message });
  }

  const signedValue = `${timestampHeader}.${rawBody}`;
  let signatureValid = false;
  for (const secret of secrets) {
    const expected = await sign(secret, signedValue);
    signatureValid = equalSignatures(suppliedSignature, expected) || signatureValid;
  }
  if (!signatureValid) return jsonResponse(401, { error: 'Invalid webhook signature.' });

  let payload: ReturnType<typeof validatePayload>;
  try {
    payload = validatePayload(JSON.parse(rawBody) as unknown);
  } catch (error) {
    return jsonResponse(400, { error: error instanceof Error ? error.message : 'Invalid event payload.' });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const hashBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawBody)));
  const payloadHash = Array.from(hashBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const { data, error } = await supabase.rpc('ingest_attendance_events', {
    p_source_system: payload.sourceSystem,
    p_batch_id: payload.batchId,
    p_batch_hash: payloadHash,
    p_events: payload.events,
  });
  if (error) {
    if (error.message.includes('reused with a different')) {
      return jsonResponse(409, { error: 'A batch or event ID was reused with different data. Reconcile with the source system.' });
    }
    console.error('Attendance ingestion RPC failed:', error.code ?? 'unknown');
    return jsonResponse(502, { error: 'Attendance batch could not be processed. Retry with the same batch ID.' });
  }

  return jsonResponse(200, { ok: true, result: data });
});
