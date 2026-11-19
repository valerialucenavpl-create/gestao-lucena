// Frete → Frete de Fornecedor: custo médio por kg do frete FOB (pago por
// nós) pra trazer o produto do fornecedor. Diferente do frete até o cliente
// (aba ao lado, por km): este entra como CUSTO dentro do item (ex.: porta de
// enrolar = peso estimado × R$/kg), não como linha de frete no orçamento.
import React, { useEffect, useState } from "react";
import { formatMoneyInputBR, parseMoneyInputBR, sanitizeMoneyInputBR } from "../utils/money";
import {
  SQL_PORTA,
  SupplierFreight as SupplierFreightRow,
  deleteSupplierFreight,
  loadSupplierFreights,
  saveSupplierFreight,
} from "../services/portaEnrolarServices";

const money = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const inputCls =
  "mt-1 block w-full px-3 py-2 bg-white dark:bg-gray-900 dark:text-white border border-gray-300 dark:border-gray-600 rounded-md shadow-sm";

type Props = { canEdit: boolean; canDelete: boolean };

const SupplierFreight: React.FC<Props> = ({ canEdit, canDelete }) => {
  const [rows, setRows] = useState<SupplierFreightRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [supplier, setSupplier] = useState("");
  const [city, setCity] = useState("");
  const [carrier, setCarrier] = useState("");
  const [notes, setNotes] = useState("");
  const [valueInput, setValueInput] = useState(formatMoneyInputBR(0));
  const [value, setValue] = useState(0);

  useEffect(() => {
    (async () => {
      const r = await loadSupplierFreights();
      if (r.ok) setRows(r.data);
      else setTableMissing(r.tableMissing);
      setLoading(false);
    })();
  }, []);

  const reset = () => {
    setEditingId(null);
    setSupplier("");
    setCity("");
    setCarrier("");
    setNotes("");
    setValue(0);
    setValueInput(formatMoneyInputBR(0));
  };

  const handleEdit = (r: SupplierFreightRow) => {
    setEditingId(r.id);
    setSupplier(r.supplier);
    setCity(r.city);
    setCarrier(r.carrier);
    setNotes(r.notes);
    setValue(r.valuePerKg);
    setValueInput(formatMoneyInputBR(r.valuePerKg));
  };

  const handleSave = async () => {
    if (!supplier.trim()) return alert("Informe o fornecedor.");
    setSaving(true);
    const r = await saveSupplierFreight({ supplier, city, carrier, notes, valuePerKg: value }, editingId || undefined);
    setSaving(false);
    if (!r.ok) return alert("Não foi possível salvar: " + r.message);
    setRows((prev) => (editingId ? prev.map((x) => (x.id === editingId ? r.data : x)) : [...prev, r.data]));
    reset();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Excluir esse frete de fornecedor?")) return;
    const r = await deleteSupplierFreight(id);
    if (!r.ok) return alert("Não foi possível excluir: " + r.message);
    setRows((prev) => prev.filter((x) => x.id !== id));
    if (editingId === id) reset();
  };

  if (loading) return <p className="text-sm text-gray-400">Carregando...</p>;

  if (tableMissing) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        A tabela de frete de fornecedor ainda não existe. Rode no Supabase (SQL Editor) o arquivo <b>{SQL_PORTA}</b> e
        recarregue a página.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {canEdit && (
        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-sm p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              {editingId ? "Editar frete de fornecedor" : "Novo frete de fornecedor"}
            </h2>
            <p className="text-xs text-gray-500">
              Valor médio por kg do frete FOB (pago por nós). Entra como custo do produto — o cliente não vê.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">Fornecedor</span>
              <input value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Ex: Guaru Portas" className={inputCls} />
            </label>
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">Cidade de origem</span>
              <input value={city} onChange={(e) => setCity(e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">Transportadora</span>
              <input value={carrier} onChange={(e) => setCarrier(e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">Valor por kg (R$)</span>
              <input
                type="text"
                inputMode="decimal"
                value={valueInput}
                onChange={(e) => {
                  const raw = sanitizeMoneyInputBR(e.target.value);
                  setValueInput(raw);
                  setValue(parseMoneyInputBR(raw));
                }}
                onBlur={() => setValueInput(formatMoneyInputBR(value))}
                className={inputCls}
              />
            </label>
          </div>
          <label className="block">
            <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">Observações</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex: média dos últimos 5 CT-e" className={inputCls} />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-5 py-2 bg-primary-600 hover:bg-primary-700 text-white font-semibold rounded-lg disabled:opacity-50"
            >
              {saving ? "Salvando..." : editingId ? "Salvar alterações" : "Salvar"}
            </button>
            {editingId && (
              <button type="button" onClick={reset} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:underline">
                Cancelar
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-sm p-6">
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Fretes de fornecedor ({rows.length})</h3>
        {rows.length === 0 ? (
          <p className="text-sm text-gray-400">Nenhum frete de fornecedor cadastrado ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-900/40 text-xs uppercase text-gray-500 dark:text-gray-400">
                <tr>
                  <th className="px-3 py-2 text-left">Fornecedor</th>
                  <th className="px-3 py-2 text-left">Origem</th>
                  <th className="px-3 py-2 text-left">Transportadora</th>
                  <th className="px-3 py-2 text-right">R$/kg</th>
                  {canEdit && <th className="px-3 py-2 text-center">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-medium text-gray-800 dark:text-white">
                      {r.supplier}
                      {r.notes && <span className="block text-xs text-gray-400 font-normal">{r.notes}</span>}
                    </td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{r.city || "—"}</td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{r.carrier || "—"}</td>
                    <td className="px-3 py-2 text-right font-semibold text-gray-800 dark:text-white">{money(r.valuePerKg)}</td>
                    {canEdit && (
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        <button type="button" onClick={() => handleEdit(r)} className="px-2 text-blue-600 hover:underline text-xs font-semibold">
                          Editar
                        </button>
                        {canDelete && (
                          <button type="button" onClick={() => handleDelete(r.id)} className="px-2 text-red-600 hover:underline text-xs font-semibold">
                            Excluir
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default SupplierFreight;
