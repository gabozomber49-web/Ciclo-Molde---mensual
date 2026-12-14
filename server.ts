import 'dotenv/config';
import dns from 'dns/promises';
import express from 'express';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '1mb' }));

interface PredictAssetInput {
  code: string;
  name: string;
  assetType: 'machine' | 'mold';
  line: string;
  currentCycles: number;
  maxCycles: number;
  cycleTimeSec: number;
  cavities: number;
  tonnage: number;
  status: string;
  requiredPartsSummary: Array<{
    sku: string;
    name: string;
    requiredQty: number;
    availableQty: number;
    leadTimeDays: number;
  }>;
}

interface PredictLogInput {
  assetCode: string;
  cyclesDelta: number;
  utilizationPct: number;
  source: string;
  shift?: string;
  timestampIso?: string;
}

interface PredictRequestBody {
  activeShift: string;
  currentDateIso: string;
  assets: PredictAssetInput[];
  cycleLogs: PredictLogInput[];
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

app.post('/api/ai/predict-wear', async (req, res) => {
  try {
    const body = req.body as PredictRequestBody | undefined;
    if (!body || !Array.isArray(body.assets) || body.assets.length === 0) {
      return res.status(400).json({
        error: 'Se requiere al menos un equipo o molde para generar la predicción.',
      });
    }

    let ai: GoogleGenAI;
    try {
      ai = createGeminiClient();
    } catch {
      return res.status(500).json({
        error:
          'La clave GEMINI_API_KEY no está configurada en el servidor. Configúrala en el panel Settings > Secrets.',
      });
    }

    const sanitizedAssets = body.assets.slice(0, 40).map((a) => {
      const assetLogs = (body.cycleLogs ?? []).filter((l) => l.assetCode === a.code);
      const totalLoggedDelta = assetLogs.reduce((acc, l) => acc + Math.max(0, l.cyclesDelta || 0), 0);
      const remainingCycles = Math.max(0, (a.maxCycles || 0) - (a.currentCycles || 0));
      const nominalCyclesPerHour = a.cycleTimeSec > 0 ? Math.round(3600 / a.cycleTimeSec) : 200;

      return {
        code: String(a.code || '').slice(0, 32),
        name: String(a.name || '').slice(0, 120),
        assetType: a.assetType === 'mold' ? 'mold' : 'machine',
        line: String(a.line || '').slice(0, 80),
        currentCycles: Number(a.currentCycles) || 0,
        maxCycles: Number(a.maxCycles) || 1,
        remainingCycles,
        utilizationPct: a.maxCycles > 0 ? Math.round(((a.currentCycles || 0) / a.maxCycles) * 1000) / 10 : 0,
        cycleTimeSec: Number(a.cycleTimeSec) || 15,
        nominalCyclesPerHour,
        historicalLogCount: assetLogs.length,
        recentLoggedCyclesSum: totalLoggedDelta,
        recentShiftsObserved: Array.from(new Set(assetLogs.map((l) => l.shift).filter(Boolean))),
        requiredParts: (a.requiredPartsSummary ?? []).slice(0, 10),
      };
    });

    const currentDateIso = String(body.currentDateIso || new Date().toISOString());
    const activeShift = String(body.activeShift || 'matutino');

    const promptPayload = {
      currentDateIso,
      activeShift,
      plantOperatingAssumption:
        'Considere operación industrial estándar (hasta 3 turnos de 8h = 24h/día o ritmo observado en historial de ingestas).',
      assets: sanitizedAssets,
      recentCycleEvents: (body.cycleLogs ?? []).slice(0, 35),
    };

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analiza la telemetría histórica de ciclos de estas máquinas y moldes y estima exactamente en cuántos días cada uno alcanzará el 100% de desgaste.\n\nDatos de planta:\n${JSON.stringify(promptPayload, null, 2)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'Eres un ingeniero senior de confiabilidad y manufactura (RCM/TPM). Estima con precisión matemática y criterio industrial en cuántos días exactos (número decimal con 1 decimal, 0 si ya está en >=100%) cada maquinaria o molde alcanzará el 100% de sus ciclos límite según su ritmo histórico observado en recentCycleEvents y su cadencia nominal (nominalCyclesPerHour). Calcula estimatedTargetDateIso sumando estimatedDaysTo100 a currentDateIso en formato YYYY-MM-DD. Compara estimatedDaysTo100 contra el leadTimeDays de refacciones faltantes para advertir si el tiempo de compra supera los días de vida restante. Responde siempre en español técnico claro y conciso.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            plantSummary: {
              type: Type.STRING,
              description: 'Resumen ejecutivo breve (2 oraciones) sobre los riesgos próximos de paro al 100% y urgencia de refacciones.',
            },
            predictions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  assetCode: { type: Type.STRING },
                  estimatedDaysTo100: {
                    type: Type.NUMBER,
                    description: 'Días exactos estimados hasta alcanzar el 100% de ciclos límite (0 si ya alcanzó 100%).',
                  },
                  estimatedHoursTo100: {
                    type: Type.NUMBER,
                    description: 'Horas de operación estimadas hasta el 100%.',
                  },
                  estimatedTargetDateIso: {
                    type: Type.STRING,
                    description: 'Fecha estimada YYYY-MM-DD en que alcanzará el 100%.',
                  },
                  predictedDailyCycles: {
                    type: Type.NUMBER,
                    description: 'Ritmo diario estimado en ciclos/día basado en el historial y cadencia.',
                  },
                  confidenceLevel: {
                    type: Type.STRING,
                    enum: ['alta', 'media', 'baja'],
                  },
                  riskLevel: {
                    type: Type.STRING,
                    enum: ['critico', 'alto', 'moderado', 'bajo'],
                  },
                  sparePartsRiskNote: {
                    type: Type.STRING,
                    description: 'Evaluación breve de si hay tiempo suficiente para surtir refacciones antes del 100%.',
                  },
                  recommendation: {
                    type: Type.STRING,
                    description: 'Acción recomendada concreta de mantenimiento o programación.',
                  },
                },
                required: [
                  'assetCode',
                  'estimatedDaysTo100',
                  'estimatedHoursTo100',
                  'estimatedTargetDateIso',
                  'predictedDailyCycles',
                  'confidenceLevel',
                  'riskLevel',
                  'sparePartsRiskNote',
                  'recommendation',
                ],
              },
            },
          },
          required: ['plantSummary', 'predictions'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return res.status(502).json({
        error: 'El modelo Gemini devolvió una respuesta vacía. Intenta nuevamente.',
      });
    }

    const parsed = JSON.parse(rawText) as {
      plantSummary: string;
      predictions: Array<Record<string, unknown>>;
    };

    return res.json({
      model: 'gemini-4-hydrogen',
      generatedAtIso: new Date().toISOString(),
      ...parsed,
    });
  } catch (error) {
    console.error('Error in /api/ai/predict-wear:', error);
    const msg = error instanceof Error ? error.message : String(error);

    if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
      return res.status(403).json({
        error:
          'Clave de Gemini inválida o sin permisos. Verifica tu clave en Settings > Secrets.',
      });
    }
    if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
      return res.status(429).json({
        error:
          'Límite de solicitudes de Gemini alcanzado temporalmente. Espera unos segundos e intenta de nuevo.',
      });
    }

    return res.status(502).json({
      error: `Error al consultar el modelo de predicción Gemini: ${msg}`,
    });
  }
});

interface FirebaseConfigFile {
  apiKey?: string;
}

function getFirebaseWebApiKey(): string | null {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseConfigFile;
    return typeof parsed.apiKey === 'string' && parsed.apiKey.length > 0 ? parsed.apiKey : null;
  } catch {
    return null;
  }
}

async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
): Promise<{ uid: string; email?: string; emailVerified: boolean } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 4096) return null;

  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) return null;

  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(5000),
    },
  );
  if (!resp.ok) return null;

  const data = (await resp.json()) as {
    users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
  };
  const firstUser = data.users?.[0];
  if (!firstUser?.localId) return null;

  return {
    uid: firstUser.localId,
    email: firstUser.email,
    emailVerified: Boolean(firstUser.emailVerified),
  };
}

function isPrivateOrReservedIp(ip: string): boolean {
  const cleanIp = ip.split('%')[0].toLowerCase();
  const family = net.isIP(cleanIp);
  if (family === 4) {
    const parts = cleanIp.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    if (cleanIp === '::' || cleanIp === '::1') return true;
    if (cleanIp.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(cleanIp.slice('::ffff:'.length));
    }
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true;
    if (
      cleanIp.startsWith('fe8') ||
      cleanIp.startsWith('fe9') ||
      cleanIp.startsWith('fea') ||
      cleanIp.startsWith('feb')
    ) {
      return true;
    }
    if (cleanIp.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function validatePublicWebhookUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('La URL del webhook no tiene un formato válido.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('El webhook debe utilizar protocolo HTTPS seguro.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('La URL del webhook no debe incluir credenciales embebidas.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('El destino del webhook no puede apuntar a hosts locales o internos.');
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('El destino del webhook no puede apuntar a direcciones IP privadas.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true });
  if (resolved.length === 0 || resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
    throw new Error('El dominio del webhook resuelve a una dirección de red restringida.');
  }

  return parsed;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

interface ReorderDispatchBody {
  part?: {
    sku?: string;
    name?: string;
    category?: string;
    location?: string;
    stockQty?: number;
    minStock?: number;
    leadTimeDays?: number;
    unitCostUsd?: number;
  };
  shift?: string;
  triggerSource?: string;
  config?: {
    emailEnabled?: boolean;
    emailRecipients?: string;
    webhookEnabled?: boolean;
    webhookUrl?: string;
    webhookFormat?: 'generic_json' | 'slack' | 'teams';
    includeLeadTimeEstimate?: boolean;
  };
}

app.get('/api/alerts/reorder/capabilities', async (req, res) => {
  const verified = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!verified) {
    return res.status(401).json({ error: 'Sesión no autorizada.' });
  }
  const hasEmailProvider = Boolean(
    process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim().length > 0,
  );
  return res.json({
    emailProviderConfigured: hasEmailProvider,
    webhookSupported: true,
  });
});

app.post('/api/alerts/reorder/dispatch', async (req, res) => {
  try {
    const verified = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!verified || !verified.emailVerified) {
      return res.status(401).json({ error: 'Autenticación de planta requerida para enviar alertas.' });
    }

    const body = req.body as ReorderDispatchBody | undefined;
    if (!body?.part || typeof body.part.sku !== 'string' || typeof body.part.name !== 'string') {
      return res.status(400).json({ error: 'Faltan datos válidos de la refacción MRO.' });
    }

    const sku = body.part.sku.trim().slice(0, 40);
    const name = body.part.name.trim().slice(0, 120);
    const category = String(body.part.category ?? 'MRO').trim().slice(0, 60);
    const location = String(body.part.location ?? 'Almacén').trim().slice(0, 60);
    const stockQty = Math.max(0, Math.round(Number(body.part.stockQty) || 0));
    const minStock = Math.max(0, Math.round(Number(body.part.minStock) || 0));
    const leadTimeDays = Math.max(0, Math.round(Number(body.part.leadTimeDays) || 0));
    const unitCostUsd = Math.max(0, Number(body.part.unitCostUsd) || 0);
    const shift = String(body.shift ?? 'matutino').slice(0, 20);
    const triggerSource = String(body.triggerSource ?? 'stock_adjust').slice(0, 30);

    const cfg = body.config ?? {};
    const useEmail = Boolean(cfg.emailEnabled && typeof cfg.emailRecipients === 'string' && cfg.emailRecipients.trim());
    const useWebhook = Boolean(cfg.webhookEnabled && typeof cfg.webhookUrl === 'string' && cfg.webhookUrl.trim());
    const webhookFormat =
      cfg.webhookFormat === 'slack' || cfg.webhookFormat === 'teams' ? cfg.webhookFormat : 'generic_json';
    const includeLeadTime = Boolean(cfg.includeLeadTimeEstimate);

    const details: string[] = [];
    let anySent = false;
    let anyFailed = false;
    let emailFallbackRequired = false;

    const leadLine = includeLeadTime
      ? `Lead time estimado de compra: ${leadTimeDays} días.`
      : '';
    const alertHeadline = `[CicloMold MES] Alerta de Reorden MRO: ${sku} (${stockQty}/${minStock} u.)`;
    const alertBody =
      `Refacción: ${name} (${sku}) | Categoría: ${category} | Ubicación: ${location}. ` +
      `Stock actual: ${stockQty} u. (Mínimo de reorden: ${minStock} u.). ` +
      `Turno: ${shift}. ${leadLine}`.trim();

    if (useWebhook && cfg.webhookUrl) {
      try {
        const safeUrl = await validatePublicWebhookUrl(cfg.webhookUrl.trim());
        let webhookPayload: Record<string, unknown>;

        if (webhookFormat === 'slack') {
          webhookPayload = {
            text: `*${alertHeadline}*\n${alertBody}`,
          };
        } else if (webhookFormat === 'teams') {
          webhookPayload = {
            '@type': 'MessageCard',
            '@context': 'https://schema.org/extensions',
            summary: alertHeadline,
            themeColor: stockQty === 0 ? 'DC2626' : 'D97706',
            title: alertHeadline,
            text: alertBody,
          };
        } else {
          webhookPayload = {
            event: 'mro.reorder_point_reached',
            timestampIso: new Date().toISOString(),
            triggerSource,
            shift,
            sparePart: {
              sku,
              name,
              category,
              location,
              stockQty,
              minStock,
              unitCostUsd,
              ...(includeLeadTime ? { leadTimeDays } : {}),
            },
            message: alertBody,
          };
        }

        const webhookRes = await fetch(safeUrl.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(webhookPayload),
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
        });

        if (webhookRes.ok) {
          anySent = true;
          details.push(`Webhook HTTP ${webhookRes.status} entregado a ${safeUrl.host}.`);
        } else {
          anyFailed = true;
          details.push(`Webhook respondió HTTP ${webhookRes.status} en ${safeUrl.host}.`);
        }
      } catch (err) {
        anyFailed = true;
        details.push(err instanceof Error ? err.message : 'Error al enviar webhook.');
      }
    }

    if (useEmail && cfg.emailRecipients) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const recipients = cfg.emailRecipients
        .split(',')
        .map((e) => e.trim())
        .filter((e) => emailRegex.test(e))
        .slice(0, 10);

      if (recipients.length === 0) {
        anyFailed = true;
        details.push('Sin destinatarios de correo electrónico válidos.');
      } else {
        const resendKey = process.env.RESEND_API_KEY?.trim();
        const emailFrom = process.env.ALERT_EMAIL_FROM?.trim() || 'onboarding@resend.dev';

        if (resendKey) {
          try {
            const html = `
              <div style="font-family: sans-serif; color: #0f172a; line-height: 1.5;">
                <h2 style="margin: 0 0 12px;">${escapeHtml(alertHeadline)}</h2>
                <p>Se alcanzó el punto de reorden mínimo en almacén MRO:</p>
                <ul>
                  <li><strong>SKU:</strong> ${escapeHtml(sku)}</li>
                  <li><strong>Refacción:</strong> ${escapeHtml(name)} (${escapeHtml(category)})</li>
                  <li><strong>Ubicación:</strong> ${escapeHtml(location)}</li>
                  <li><strong>Stock actual / Mínimo:</strong> ${stockQty} / ${minStock} unidades</li>
                  ${includeLeadTime ? `<li><strong>Lead time proveedor:</strong> ${leadTimeDays} días</li>` : ''}
                  <li><strong>Turno operativo:</strong> ${escapeHtml(shift)}</li>
                </ul>
              </div>
            `;

            const emailRes = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${resendKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: emailFrom,
                to: recipients,
                subject: alertHeadline,
                html,
              }),
              signal: AbortSignal.timeout(6000),
            });

            if (emailRes.ok) {
              anySent = true;
              details.push(`Correo enviado a ${recipients.join(', ')}.`);
            } else {
              anyFailed = true;
              details.push(`Proveedor de correo respondió HTTP ${emailRes.status}.`);
            }
          } catch (err) {
            anyFailed = true;
            details.push(err instanceof Error ? err.message : 'Error al enviar correo.');
          }
        } else {
          emailFallbackRequired = true;
          details.push(
            `Correo preparado para ${recipients.join(', ')} (configura RESEND_API_KEY para envío SMTP/API automático).`,
          );
        }
      }
    }

    const overallStatus = anyFailed && !anySent ? 'failed' : anySent ? 'sent' : 'logged';
    return res.json({
      overallStatus,
      emailFallbackRequired,
      summary: details.join(' ').slice(0, 300) || 'Alerta registrada.',
    });
  } catch (error) {
    console.error('Error in /api/alerts/reorder/dispatch:', error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Error interno al despachar alerta.',
    });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build directory not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`CicloMold MES server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
