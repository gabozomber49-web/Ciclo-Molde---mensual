import React from 'react';
import {
  AssetFactory,
  AssetRecord,
  DEFAULT_WARNING_THRESHOLD_PCT,
  SparePartsInventory,
  normalizeWarningThresholdPct,
} from '../domain/manufacturing';
import { StatusIndicator } from './StatusIndicator';

interface OopArchitectureViewProps {
  assets: AssetRecord[];
  inventory: SparePartsInventory;
  warningThresholdPct?: number;
}

export function OopArchitectureView({
  assets,
  inventory,
  warningThresholdPct = DEFAULT_WARNING_THRESHOLD_PCT,
}: OopArchitectureViewProps) {
  const normalizedThreshold = normalizeWarningThresholdPct(warningThresholdPct);
  const warningRatio = normalizedThreshold / 100;
  const domainInstances = assets.map((rec) => AssetFactory.fromRecord(rec));

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900 mb-1">
          Modelo Orientado a Objetos (POO) y Reglas de Manufactura
        </h2>
        <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
          La lógica de piso de producción está encapsulada en clases TypeScript estrictas que separan los invariantes de ingeniería de la capa de persistencia en Firestore. Cada maquinaria o molde instanciado valida sus ciclos, evalúa su máquina de estados y consulta el agregado de inventario al alcanzar el 100%.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-6 pt-6 border-t border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-1">
              1. Encapsulamiento e Invariantes
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              La clase abstracta <span className="font-mono text-slate-900">IndustrialAsset</span> protege{' '}
              <span className="font-mono text-slate-900">_currentCycles</span> y{' '}
              <span className="font-mono text-slate-900">_maxCycles</span>. Ningún delta negativo o límite cero puede corromper el contador.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-1">
              2. Herencia y Polimorfismo
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              <span className="font-mono text-slate-900">InjectionMold</span> y{' '}
              <span className="font-mono text-slate-900">ProductionMachine</span> sobrescriben{' '}
              <span className="font-mono text-slate-900">estimateHourlyOutput()</span> y{' '}
              <span className="font-mono text-slate-900">getMaintenanceProtocol()</span> según cavidades o tonelaje.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-1">
              3. Máquina de Estados y BOM
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              <span className="font-mono text-slate-900">ingestCycles()</span> evalúa {normalizedThreshold}% (Amarillo) y 100% (Rojo), invocando{' '}
              <span className="font-mono text-slate-900">SparePartsInventory.verifyRequirements()</span> contra Firestore.
            </p>
          </div>
        </div>
      </section>

      {/* Live Polymorphic Instance Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Instancias Polimórficas Activas en Memoria
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Resultado en tiempo real de <span className="font-mono">AssetFactory.fromRecord(doc)</span> sobre tus documentos de Firestore.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            {domainInstances.length} objetos · {inventory.getAll().length} refacciones indexadas
          </span>
        </div>

        {domainInstances.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Registra o inicializa equipos para inspeccionar sus instancias de clase en vivo.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-4">Clase Instanciada</th>
                  <th className="py-3 px-4">getEngineeringSpecsLabel()</th>
                  <th className="py-3 px-4 text-right">estimateHourlyOutput()</th>
                  <th className="py-3 px-4">evaluateStatus()</th>
                  <th className="py-3 px-4">verifyRequirements()</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {domainInstances.map((instance) => {
                  const className = instance.assetType === 'mold' ? 'InjectionMold' : 'ProductionMachine';
                  const status = instance.evaluateStatus(warningRatio);
                  const bomCheck = inventory.verifyRequirements(instance.requiredParts);
                  const metric = instance.getSpecificTelemetry();

                  return (
                    <tr key={instance.id}>
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {instance.code}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {className}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {instance.getEngineeringSpecsLabel()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {metric.value}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusIndicator
                          status={status}
                          warningThresholdPct={normalizedThreshold}
                          compact
                        />
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {bomCheck.allSufficient ? (
                          <span className="text-emerald-700 font-medium">
                            Listo ({bomCheck.totalRequiredUnits} pzas)
                          </span>
                        ) : (
                          <span className="text-red-700 font-semibold">
                            Déficit ({bomCheck.missingSkus.join(', ')})
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
