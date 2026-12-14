import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Mail,
  OctagonAlert,
  Send,
  Webhook,
} from 'lucide-react';
import {
  NotificationSettingRecord,
  OperationalShift,
  ReorderAlertRecord,
  SparePartRecord,
  WebhookFormat,
  formatShiftLabel,
} from '../domain/manufacturing';
import { auth } from '../firebase';
import {
  DispatchReorderOutcome,
  SaveNotificationSettingInput,
} from '../services/plantFirestore';

interface MroNotificationsPanelProps {
  userEmail: string;
  activeShift: OperationalShift;
  spareParts: SparePartRecord[];
  settings: NotificationSettingRecord | null;
  reorderAlerts: ReorderAlertRecord[];
  onSaveSettings: (input: SaveNotificationSettingInput) => Promise<void>;
  onDispatchAlert: (part: SparePartRecord) => Promise<DispatchReorderOutcome | null>;
}

function formatAlertDate(ts: unknown): string {
  if (
    ts &&
    typeof ts === 'object' &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toLocaleString('es-MX', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Reciente';
}

function buildMailtoHref(recipients: string, part: SparePartRecord): string {
  const cleanTo = recipients
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(',');
  const subject = `[CicloMold MES] Alerta de Reorden MRO: ${part.sku} (${part.stockQty}/${part.minStock} u.)`;
  const body =
    `Alerta de punto de reorden mínimo en almacén MRO:\n\n` +
    `- SKU: ${part.sku}\n` +
    `- Refacción: ${part.name}\n` +
    `- Ubicación: ${part.location}\n` +
    `- Stock actual: ${part.stockQty} u.\n` +
    `- Stock mínimo configurado: ${part.minStock} u.\n` +
    `- Lead time proveedor: ${part.leadTimeDays} días\n\n` +
    `Por favor gestionar orden de compra para evitar paros por falta de refacciones.`;
  return `mailto:${encodeURIComponent(cleanTo)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function MroNotificationsPanel({
  userEmail,
  activeShift,
  spareParts,
  settings,
  reorderAlerts,
  onSaveSettings,
  onDispatchAlert,
}: MroNotificationsPanelProps) {
  const [autoAlertsEnabled, setAutoAlertsEnabled] = useState<boolean>(
    settings?.autoAlertsEnabled ?? true,
  );
  const [emailEnabled, setEmailEnabled] = useState<boolean>(settings?.emailEnabled ?? true);
  const [emailRecipients, setEmailRecipients] = useState<string>(
    settings?.emailRecipients ?? userEmail,
  );
  const [webhookEnabled, setWebhookEnabled] = useState<boolean>(
    settings?.webhookEnabled ?? false,
  );
  const [webhookUrl, setWebhookUrl] = useState<string>(settings?.webhookUrl ?? '');
  const [webhookFormat, setWebhookFormat] = useState<WebhookFormat>(
    settings?.webhookFormat ?? 'generic_json',
  );
  const [includeLeadTimeEstimate, setIncludeLeadTimeEstimate] = useState<boolean>(
    settings?.includeLeadTimeEstimate ?? true,
  );
  const [cooldownMinutes, setCooldownMinutes] = useState<number>(
    settings?.cooldownMinutes ?? 60,
  );

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [busyPartId, setBusyPartId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'warn' | 'err';
    message: string;
    mailtoHref?: string;
  } | null>(null);
  const [emailProviderConfigured, setEmailProviderConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    if (!settings) return;
    setAutoAlertsEnabled(settings.autoAlertsEnabled);
    setEmailEnabled(settings.emailEnabled);
    setEmailRecipients(settings.emailRecipients || userEmail);
    setWebhookEnabled(settings.webhookEnabled);
    setWebhookUrl(settings.webhookUrl);
    setWebhookFormat(settings.webhookFormat);
    setIncludeLeadTimeEstimate(settings.includeLeadTimeEstimate);
    setCooldownMinutes(settings.cooldownMinutes);
  }, [settings, userEmail]);

  useEffect(() => {
    let active = true;
    const checkCapabilities = async () => {
      try {
        const user = auth.currentUser;
        if (!user) return;
        const token = await user.getIdToken();
        const res = await fetch('/api/alerts/reorder/capabilities', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { emailProviderConfigured?: boolean };
        if (active) {
          setEmailProviderConfigured(Boolean(data.emailProviderConfigured));
        }
      } catch {
        // Ignore capability probe failures silently
      }
    };
    void checkCapabilities();
    return () => {
      active = false;
    };
  }, []);

  const lowStockParts = useMemo(
    () =>
      spareParts
        .filter((p) => p.stockQty <= p.minStock)
        .sort((a, b) => a.stockQty - b.stockQty),
    [spareParts],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (webhookEnabled && webhookUrl.trim()) {
      try {
        const parsed = new URL(webhookUrl.trim());
        if (parsed.protocol !== 'https:') {
          setFeedback({
            type: 'err',
            message: 'La URL del webhook debe comenzar con https:// por seguridad.',
          });
          return;
        }
      } catch {
        setFeedback({
          type: 'err',
          message: 'Ingresa una URL de webhook válida (por ejemplo https://hooks.slack.com/...).',
        });
        return;
      }
    }

    setSaving(true);
    try {
      await onSaveSettings({
        autoAlertsEnabled,
        emailEnabled,
        emailRecipients,
        webhookEnabled,
        webhookUrl,
        webhookFormat,
        includeLeadTimeEstimate,
        cooldownMinutes,
      });
      setFeedback({
        type: 'ok',
        message: 'Configuración de alertas y punto de reorden guardada en Firestore.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        message: err instanceof Error ? err.message : 'No se pudo guardar la configuración.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerForPart = async (part: SparePartRecord, isTest = false) => {
    setFeedback(null);
    if (isTest) setTesting(true);
    else setBusyPartId(part.id);

    try {
      // Persist unsaved form edits automatically before dispatching test
      await onSaveSettings({
        autoAlertsEnabled,
        emailEnabled,
        emailRecipients,
        webhookEnabled,
        webhookUrl,
        webhookFormat,
        includeLeadTimeEstimate,
        cooldownMinutes,
      });

      const outcome = await onDispatchAlert(part);
      if (!outcome) return;

      const mailtoHref =
        outcome.emailFallbackRequired && emailRecipients.trim()
          ? buildMailtoHref(emailRecipients, part)
          : undefined;

      setFeedback({
        type:
          outcome.dispatchStatus === 'failed'
            ? 'err'
            : outcome.dispatchStatus === 'logged'
              ? 'warn'
              : 'ok',
        message: `${part.sku}: ${outcome.responseDetail}`,
        mailtoHref,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        message: err instanceof Error ? err.message : 'No se pudo enviar la alerta.',
      });
    } finally {
      setTesting(false);
      setBusyPartId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Configuration Form */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Bell className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Notificaciones Automáticas y Punto de Reorden MRO
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Dispara alertas por correo electrónico o webhook HTTPS cuando cualquier refacción alcance stock ≤ mínimo configurado.
              </p>
            </div>
          </div>

          <span className="text-xs font-mono tabular-nums text-slate-600">
            {lowStockParts.length} SKUs en punto de reorden
          </span>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="p-6 space-y-6">
          {/* Global Toggle & Cooldown */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-6 border-b border-slate-100">
            <label className="md:col-span-2 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoAlertsEnabled}
                onChange={(e) => setAutoAlertsEnabled(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Activar disparo automático en movimientos de almacén y mantenimiento
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Evalúa el punto de reorden cada vez que se ajusta inventario o se consume un kit en mantenimiento ({formatShiftLabel(activeShift)}).
                </div>
              </div>
            </label>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ventana anti-repetición por SKU
              </label>
              <select
                value={cooldownMinutes}
                onChange={(e) => setCooldownMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
              >
                <option value={0}>Sin espera (cada ajuste ≤ mínimo)</option>
                <option value={15}>15 minutos</option>
                <option value={60}>60 minutos (Recomendado)</option>
                <option value={240}>4 horas</option>
                <option value={1440}>24 horas</option>
              </select>
            </div>
          </div>

          {/* Channels Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Email Channel */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-slate-700" />
                  <h4 className="text-sm font-semibold text-slate-900">Alertas por Correo</h4>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={emailEnabled}
                    onChange={(e) => setEmailEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  <span>Habilitado</span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Destinatarios (separados por coma)
                </label>
                <input
                  type="text"
                  disabled={!emailEnabled}
                  value={emailRecipients}
                  onChange={(e) => setEmailRecipients(e.target.value)}
                  placeholder="compras@planta.com, mantenimiento@planta.com"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>

              <div className="text-xs text-slate-500">
                {emailProviderConfigured === true
                  ? 'Envío automático de correo activo en el servidor.'
                  : 'Si el servidor no tiene clave de correo (RESEND_API_KEY), el aviso queda registrado en la bitácora y habilita acceso directo para enviarlo desde tu cliente de correo.'}
              </div>
            </div>

            {/* Webhook Channel */}
            <div className="border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Webhook className="w-4 h-4 text-slate-700" />
                  <h4 className="text-sm font-semibold text-slate-900">Webhook HTTPS (Slack / Teams / ERP)</h4>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={webhookEnabled}
                    onChange={(e) => setWebhookEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  <span>Habilitado</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    URL Endpoint HTTPS
                  </label>
                  <input
                    type="url"
                    disabled={!webhookEnabled}
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://hooks.slack.com/services/..."
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Formato Payload
                  </label>
                  <select
                    disabled={!webhookEnabled}
                    value={webhookFormat}
                    onChange={(e) => setWebhookFormat(e.target.value as WebhookFormat)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="generic_json">JSON Estándar</option>
                    <option value="slack">Slack Incoming</option>
                    <option value="teams">Microsoft Teams</option>
                  </select>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeLeadTimeEstimate}
                  onChange={(e) => setIncludeLeadTimeEstimate(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
                />
                <span>Incluir lead time de proveedor (días) y costo unitario en el payload</span>
              </label>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-3 ${
                feedback.type === 'err'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : feedback.type === 'warn'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {feedback.type === 'err' ? (
                  <OctagonAlert className="w-4 h-4 shrink-0" />
                ) : feedback.type === 'warn' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>

              {feedback.mailtoHref && (
                <a
                  href={feedback.mailtoHref}
                  className="px-3 py-1.5 bg-white border border-amber-300 rounded-md font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                >
                  Abrir borrador en cliente de correo
                </a>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              disabled={testing || spareParts.length === 0}
              onClick={() => {
                const target = lowStockParts[0] ?? spareParts[0];
                if (target) void handleTriggerForPart(target, true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testing ? 'Enviando prueba...' : 'Probar Envío de Alerta'}</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {saving ? 'Guardando...' : 'Guardar Configuración'}
            </button>
          </div>
        </form>
      </section>

      {/* Low-stock items currently at or below reorder point */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Refacciones en Punto de Reorden Mínimo (Stock ≤ Mínimo)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Dispara manualmente una orden de aviso por correo o webhook para cualquiera de estos SKUs.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {lowStockParts.length} SKUs
          </span>
        </div>

        {lowStockParts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Todas las refacciones se encuentran por encima de su punto de reorden mínimo.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">SKU</th>
                  <th className="py-2.5 px-4">Refacción</th>
                  <th className="py-2.5 px-4 text-right">Stock</th>
                  <th className="py-2.5 px-4 text-right">Mínimo</th>
                  <th className="py-2.5 px-4 text-right">Lead Time</th>
                  <th className="py-2.5 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {lowStockParts.map((part) => (
                  <tr key={part.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {part.sku}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{part.name}</div>
                      <div className="text-slate-500">{part.location}</div>
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                        part.stockQty === 0 ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {part.stockQty}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {part.minStock}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {part.leadTimeDays} d
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyPartId === part.id}
                        onClick={() => void handleTriggerForPart(part, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40"
                      >
                        <Send className="w-3 h-3" />
                        <span>{busyPartId === part.id ? 'Enviando...' : 'Notificar Reorden'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Alert History Log */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Bitácora de Notificaciones de Reorden Enviadas
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {reorderAlerts.length} eventos
          </span>
        </div>

        {reorderAlerts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Aún no se han disparado notificaciones de reorden MRO.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Fecha / Turno</th>
                  <th className="py-2.5 px-4">SKU</th>
                  <th className="py-2.5 px-4 text-right">Stock / Mín</th>
                  <th className="py-2.5 px-4">Estado</th>
                  <th className="py-2.5 px-4">Destino y Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {reorderAlerts.map((alt) => (
                  <tr key={alt.id} className="align-top hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-600">
                      <div className="font-mono tabular-nums">{formatAlertDate(alt.createdAt)}</div>
                      <div className="capitalize text-slate-400">{alt.shift}</div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">{alt.partSku}</div>
                      <div className="text-slate-500 max-w-[160px] truncate">{alt.partName}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {alt.stockQty} / {alt.minStock}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {alt.dispatchStatus === 'sent' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Enviada</span>
                        </span>
                      ) : alt.dispatchStatus === 'failed' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                          <OctagonAlert className="w-3.5 h-3.5" />
                          <span>Error</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Registrada</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 max-w-md space-y-0.5">
                      <div className="font-medium text-slate-900">{alt.targetSummary}</div>
                      <div className="text-slate-500">{alt.responseDetail}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
