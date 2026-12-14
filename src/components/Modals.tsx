import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  AssetType,
  BLUEPRINT_LIMITS,
  PartRequirement,
  SparePartRecord,
} from '../domain/manufacturing';

interface NewAssetModalProps {
  isOpen: boolean;
  spareParts: SparePartRecord[];
  onClose: () => void;
  onSubmit: (data: {
    code: string;
    name: string;
    assetType: AssetType;
    subType: string;
    line: string;
    currentCycles: number;
    maxCycles: number;
    cycleTimeSec: number;
    cavities: number;
    tonnage: number;
    requiredParts: PartRequirement[];
  }) => Promise<void>;
}

export function NewAssetModal({
  isOpen,
  spareParts,
  onClose,
  onSubmit,
}: NewAssetModalProps) {
  const [assetType, setAssetType] = useState<AssetType>('mold');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [subType, setSubType] = useState('Molde Inyección Colada Caliente');
  const [line, setLine] = useState('Nave 1 · Celda Automotriz');
  const [currentCycles, setCurrentCycles] = useState('0');
  const [maxCycles, setMaxCycles] = useState('25000');
  const [cycleTimeSec, setCycleTimeSec] = useState('16');
  const [cavities, setCavities] = useState('8');
  const [tonnage, setTonnage] = useState('250');
  const [requiredParts, setRequiredParts] = useState<PartRequirement[]>(
    spareParts.length > 0 ? [{ partId: spareParts[0].id, requiredQty: 1 }] : [],
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleAddBomRow = () => {
    if (spareParts.length === 0 || requiredParts.length >= BLUEPRINT_LIMITS.maxSpecsCount) return;
    const unused = spareParts.find((p) => !requiredParts.some((r) => r.partId === p.id)) ?? spareParts[0];
    setRequiredParts((prev) => [...prev, { partId: unused.id, requiredQty: 1 }]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim() || !name.trim()) {
      setError('El código y nombre del equipo son obligatorios.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        code: code.trim(),
        name: name.trim(),
        assetType,
        subType: subType.trim() || (assetType === 'mold' ? 'Molde de Producción' : 'Maquinaria CNC'),
        line: line.trim() || 'Línea Principal',
        currentCycles: Math.max(0, Number.parseInt(currentCycles, 10) || 0),
        maxCycles: Math.max(1, Number.parseInt(maxCycles, 10) || 10000),
        cycleTimeSec: Math.max(1, Number.parseFloat(cycleTimeSec) || 15),
        cavities: Math.max(1, Number.parseInt(cavities, 10) || 1),
        tonnage: Math.max(1, Number.parseFloat(tonnage) || 100),
        requiredParts,
      });
      setCode('');
      setName('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el activo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Registrar Maquinaria o Molde
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <span className="block text-xs font-medium text-slate-600 mb-2">
              Clase POO a instanciar
            </span>
            <div className="inline-flex p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setAssetType('mold');
                  setSubType('Molde Inyección Colada Caliente');
                }}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  assetType === 'mold'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Molde (MoldeInyeccion)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAssetType('machine');
                  setSubType('Prensa Hidráulica / CNC');
                }}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  assetType === 'machine'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Maquinaria (MaquinariaProduccion)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Código del Activo (ID)
              </label>
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.codeMaxLen}
                placeholder="Ej. MOL-TAP16"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nombre descriptivo
              </label>
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.nameMaxLen}
                placeholder="Ej. Molde Tapa Hermética 16 Cav"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Subtipo técnico
              </label>
              <input
                type="text"
                maxLength={BLUEPRINT_LIMITS.subTypeMaxLen}
                value={subType}
                onChange={(e) => setSubType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Línea / Nave
              </label>
              <input
                type="text"
                maxLength={BLUEPRINT_LIMITS.lineMaxLen}
                value={line}
                onChange={(e) => setLine(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ciclos iniciales
              </label>
              <input
                type="number"
                min={0}
                value={currentCycles}
                onChange={(e) => setCurrentCycles(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Límite de ciclos (100%)
              </label>
              <input
                type="number"
                min={1}
                required
                value={maxCycles}
                onChange={(e) => setMaxCycles(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tiempo de ciclo (seg)
              </label>
              <input
                type="number"
                min={1}
                step="0.5"
                value={cycleTimeSec}
                onChange={(e) => setCycleTimeSec(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            {assetType === 'mold' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Número de cavidades
                </label>
                <input
                  type="number"
                  min={1}
                  value={cavities}
                  onChange={(e) => setCavities(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tonelaje de cierre / prensa (Ton)
                </label>
                <input
                  type="number"
                  min={1}
                  value={tonnage}
                  onChange={(e) => setTonnage(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-800">
                Kit de Refacciones Requeridas al 100% (BOM)
              </span>
              <button
                type="button"
                onClick={handleAddBomRow}
                disabled={spareParts.length === 0 || requiredParts.length >= BLUEPRINT_LIMITS.maxSpecsCount}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar refacción</span>
              </button>
            </div>

            {spareParts.length === 0 ? (
              <p className="text-xs text-slate-500">
                Aún no hay refacciones en almacén. Puedes crearlas después y vincularlas.
              </p>
            ) : (
              <div className="space-y-2">
                {requiredParts.map((req, idx) => (
                  <div key={`${req.partId}-${idx}`} className="flex items-center gap-2">
                    <select
                      value={req.partId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRequiredParts((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, partId: val } : item)),
                        );
                      }}
                      className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
                    >
                      {spareParts.map((part) => (
                        <option key={part.id} value={part.id}>
                          {part.sku} — {part.name} (Stock: {part.stockQty})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={req.requiredQty}
                      onChange={(e) => {
                        const qty = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                        setRequiredParts((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, requiredQty: qty } : item)),
                        );
                      }}
                      className="w-20 px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                      aria-label="Cantidad requerida"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRequiredParts((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-2 text-slate-400 hover:text-red-600"
                      aria-label="Quitar refacción"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && <p className="text-xs font-medium text-red-700">{error}</p>}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar Activo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface NewSparePartModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: {
    sku: string;
    name: string;
    category: string;
    stockQty: number;
    minStock: number;
    unitCostUsd: number;
    location: string;
    leadTimeDays: number;
  }) => Promise<void>;
}

export function NewSparePartModal({
  isOpen,
  onClose,
  onSubmit,
}: NewSparePartModalProps) {
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Hidráulica');
  const [stockQty, setStockQty] = useState('4');
  const [minStock, setMinStock] = useState('2');
  const [unitCostUsd, setUnitCostUsd] = useState('120');
  const [location, setLocation] = useState('Rack A-01');
  const [leadTimeDays, setLeadTimeDays] = useState('3');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!sku.trim() || !name.trim()) {
      setError('El SKU y el nombre de la refacción son obligatorios.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        sku: sku.trim(),
        name: name.trim(),
        category: category.trim() || 'General',
        stockQty: Math.max(0, Number.parseInt(stockQty, 10) || 0),
        minStock: Math.max(0, Number.parseInt(minStock, 10) || 0),
        unitCostUsd: Math.max(0, Number.parseFloat(unitCostUsd) || 0),
        location: location.trim() || 'Almacén Central',
        leadTimeDays: Math.max(0, Number.parseInt(leadTimeDays, 10) || 1),
      });
      setSku('');
      setName('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear la refacción.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Nueva Refacción en Almacén
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                SKU
              </label>
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.skuMaxLen}
                placeholder="Ej. SEL-OR-88"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Categoría
              </label>
              <input
                type="text"
                maxLength={BLUEPRINT_LIMITS.categoryMaxLen}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nombre de la refacción
            </label>
            <input
              type="text"
              required
              maxLength={BLUEPRINT_LIMITS.nameMaxLen}
              placeholder="Ej. Juego de Sellos Térmicos PEEK"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Stock actual
              </label>
              <input
                type="number"
                min={0}
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Stock mín.
              </label>
              <input
                type="number"
                min={0}
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Costo USD
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={unitCostUsd}
                onChange={(e) => setUnitCostUsd(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Lead time (d)
              </label>
              <input
                type="number"
                min={0}
                value={leadTimeDays}
                onChange={(e) => setLeadTimeDays(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Ubicación en almacén
            </label>
            <input
              type="text"
              maxLength={BLUEPRINT_LIMITS.locationMaxLen}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          {error && <p className="text-xs font-medium text-red-700">{error}</p>}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Registrar Refacción'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
