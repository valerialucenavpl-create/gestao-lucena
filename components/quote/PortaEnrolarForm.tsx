// Orçamento → Portas Automáticas de Enrolar → Porta de Enrolar Automática.
//
// A vendedora informa só Altura × Largura × Quantidade; a composição
// (perfil, eixo, motor, guias...) sai do motor de cálculo puro
// (utils/portaEnrolar.ts) com as regras de Produtos → Porta de Enrolar.
// Mesmo padrão visual/estrutura do Mármore: seções numeradas, Montagem,
// Descrição, valor estimado e "Adicionar". O cliente vê uma linha só; a
// composição vai para o detalhamento interno (igual aos acessórios de mármore).
import React, { useEffect, useMemo, useState } from "react";
import {
  Montagem,
  QuoteItem,
  QuoteItemAssemblyLine,
  QuoteItemLaborLine,
  QuoteItemMaterialLine,
  QuoteItemMontagem,
} from "../../types";
import {
  OPCIONAIS_PADRAO,
  PORTA_ENROLAR_DEFAULTS,
  PortaAjustes,
  PortaEnrolarConfig,
  PortaOpcionais,
  PortaResultado,
  PortaSlot,
  aplicarAjustes,
  calcularCustoFornecedor,
  calcularPortaEnrolar,
  descricaoParaCliente,
  formatMedidaAxL,
  horasInstalacaoPorLargura,
  nomeParaCliente,
  opcoesDeTroca,
  pesoFreteKg,
  round2,
} from "../../utils/portaEnrolar";
import {
  PortaMaterial,
  SupplierFreight,
  loadPortaConfig,
  loadPortaMaterials,
  loadSupplierFreights,
  portaPrecosPorItem,
} from "../../services/portaEnrolarServices";
import { Icon } from "../icons/Icon";

/** Preço de venda a partir do custo — implementado no NewQuote com a mesma
 *  formação de preço dos demais produtos (custo fixo, variáveis, margem,
 *  lucro mínimo e mão de obra do produto do catálogo). */
export type PortaPricing = (
  productId: string,
  materialCostTotal: number,
  quantity: number,
  /** Horas de instalação da faixa de largura (undefined = horas do produto). */
  installHours?: { prof?: number; ajud?: number } | null
) => {
  price: number;
  cost: number;
  laborCost: number;
  laborBreakdown: QuoteItemLaborLine[];
  fixedCostValue: number;
  extraMaterialCost: number;
  extraMaterialBreakdown: QuoteItemMaterialLine[];
} | null;

type Props = {
  montagens: Montagem[];
  pricing: PortaPricing;
  /** Item reaberto pelo "Editar" da lista (null = novo). */
  editingItem: QuoteItem | null;
  /** Só o Admin vê a composição dos materiais e os custos. */
  isAdmin: boolean;
  onCommit: (item: QuoteItem) => void;
};

const fmtDataHora = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";
const brl = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = (v: number, unidade: string) =>
  unidade === "UN" ? String(v) : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const OPCIONAIS_INFO: { key: keyof PortaOpcionais; label: string; hint: string }[] = [
  { key: "pintura", label: "Pintura eletrostática cor sólida (de linha)", hint: "M² da cortina" },
  { key: "alcapao", label: "Alçapão com parafusos e 1 fechadura 0,52 × 0,60", hint: "item padrão" },
  { key: "antiEsmagamento", label: "Sistema de segurança anti-esmagamento (soleira)", hint: "1 un" },
  { key: "soleiraMetalao", label: "Soleira em T com metalão 60×40", hint: "opcional em portas mais estreitas — substitui a soleira simples" },
];

const PortaEnrolarForm: React.FC<Props> = ({ montagens, pricing, editingItem, onCommit, isAdmin }) => {
  const [config, setConfig] = useState<PortaEnrolarConfig>(PORTA_ENROLAR_DEFAULTS);
  const [materials, setMaterials] = useState<PortaMaterial[]>([]);
  const [freights, setFreights] = useState<SupplierFreight[]>([]);
  const [loadingConfig, setLoadingConfig] = useState(true);
  // Quando as regras atuais foram salvas — fica gravado no item, pra saber
  // com qual versão do painel cada orçamento foi calculado.
  const [regrasEm, setRegrasEm] = useState<string | undefined>(undefined);

  const [alturaMm, setAlturaMm] = useState<number>(0);
  const [larguraMm, setLarguraMm] = useState<number>(0);
  const [quantidade, setQuantidade] = useState<number>(1);
  const [opcionais, setOpcionais] = useState<PortaOpcionais>(OPCIONAIS_PADRAO);
  const [ajustes, setAjustes] = useState<PortaAjustes>({});
  const [selectedMontagemId, setSelectedMontagemId] = useState("");
  const [itemMontagens, setItemMontagens] = useState<QuoteItemMontagem[]>([]);
  const [descricao, setDescricao] = useState("");
  const [showComposicao, setShowComposicao] = useState(false);

  // Configuração e preços sempre frescos (mesmo motivo do NewQuote buscar
  // a matéria-prima de novo ao abrir: preço editado agora já vale).
  useEffect(() => {
    let active = true;
    (async () => {
      const [cfg, mats, fr] = await Promise.all([loadPortaConfig(), loadPortaMaterials(), loadSupplierFreights()]);
      if (!active) return;
      setConfig(cfg.config);
      setRegrasEm(cfg.updatedAt);
      setMaterials(mats);
      setFreights(fr.ok ? fr.data : []);
      setLoadingConfig(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  // "Editar" na lista de itens: recarrega medidas, opcionais e ajustes.
  useEffect(() => {
    const p = editingItem?.composition?.portaEnrolar;
    if (!p) return;
    setAlturaMm(p.alturaMm);
    setLarguraMm(p.larguraMm);
    setQuantidade(p.quantidade || 1);
    setOpcionais({ ...OPCIONAIS_PADRAO, ...p.opcionais });
    setAjustes((p.ajustes || {}) as PortaAjustes);
    setItemMontagens((editingItem?.montagens || []).map((m) => ({ ...m })));
    setDescricao(editingItem?.composition?.notes || "");
  }, [editingItem]);

  const precos = useMemo(() => portaPrecosPorItem(config, materials), [config, materials]);
  const frete = freights.find((f) => f.id === config.freteFornecedorId);

  const calc = useMemo((): { resultado: PortaResultado | null; erro: string | null } => {
    if (!(alturaMm > 0) || !(larguraMm > 0)) return { resultado: null, erro: null };
    try {
      return { resultado: calcularPortaEnrolar({ alturaMm, larguraMm, opcionais }, config), erro: null };
    } catch (e: any) {
      return { resultado: null, erro: String(e?.message || e) };
    }
  }, [alturaMm, larguraMm, opcionais, config]);
  const resultado = calc.resultado;

  const linhas = useMemo(
    () => (resultado ? aplicarAjustes(resultado.linhas, ajustes, config) : []),
    [resultado, ajustes, config]
  );
  const custo = useMemo(() => calcularCustoFornecedor(linhas, precos, config), [linhas, precos, config]);
  const qtd = Math.max(1, Math.floor(Number(quantidade) || 1));
  const pesoKg = resultado ? pesoFreteKg(resultado.m2, config) : 0;
  const freteFornecedor = frete ? round2(pesoKg * frete.valuePerKg) : 0;
  const custoPorta = round2(custo.custoMaterial + freteFornecedor);
  const montagemTotal = itemMontagens.reduce((s, m) => s + (Number(m.price) || 0), 0);

  const installHours = resultado ? horasInstalacaoPorLargura(resultado.larguraMm, config) : null;
  const priced = useMemo(() => {
    if (!resultado || !config.produtoId) return null;
    return pricing(config.produtoId, custoPorta * qtd, qtd, installHours);
  }, [resultado, config.produtoId, custoPorta, qtd, pricing, installHours?.prof, installHours?.ajud]);

  const livePrice = priced ? priced.price + montagemTotal : null;
  const temAjuste = linhas.some((l) => l.manual);

  const setAjuste = (slot: PortaSlot, patch: { key?: string; quantidade?: number }) => {
    setAjustes((prev) => ({ ...prev, [slot]: { ...(prev[slot] || {}), ...patch } }));
  };

  const montagensPortao = montagens.filter((m) => m.categoria === "Portao");

  const addMontagem = () => {
    const m = montagens.find((x) => x.id === selectedMontagemId);
    if (!m) return;
    setItemMontagens((prev) => [...prev, { id: `pem-${Date.now()}`, montagemId: m.id, name: m.name, price: m.price }]);
    setSelectedMontagemId("");
  };

  const resetForm = () => {
    setAlturaMm(0);
    setLarguraMm(0);
    setQuantidade(1);
    setOpcionais(OPCIONAIS_PADRAO);
    setAjustes({});
    setItemMontagens([]);
    setSelectedMontagemId("");
    setDescricao("");
  };

  const handleAdd = () => {
    if (!(alturaMm > 0) || !(larguraMm > 0)) return alert("Informe altura e largura em milímetros (maiores que zero).");
    if (!resultado) return alert(calc.erro || "Não foi possível calcular a porta.");
    if (!config.produtoId) {
      return alert(
        'Falta escolher o produto "Porta de Enrolar Automática" em Produtos → Porta de Enrolar (é dele que vêm margem e custo fixo).'
      );
    }
    if (!priced) return alert("Produto da porta não encontrado no catálogo. Confira em Produtos → Porta de Enrolar.");
    if (custo.itensSemPreco.length > 0 && !isAdmin) {
      const ok = window.confirm(
        "Alguns materiais desta porta estão sem preço cadastrado — o valor pode sair menor que o correto.\n\nAvise o administrador. Adicionar mesmo assim?"
      );
      if (!ok) return;
    } else if (custo.itensSemPreco.length > 0) {
      const ok = window.confirm(
        `Estes itens estão sem preço em Matéria Prima e vão entrar com custo zero:\n\n• ${custo.itensSemPreco.join(
          "\n• "
        )}\n\nAdicionar mesmo assim?`
      );
      if (!ok) return;
    }

    // Matéria-prima no detalhamento: custo unitário já com desconto e IPI do
    // fornecedor, pra soma das linhas fechar com o custo do fornecedor.
    const fatorFornecedor = (1 - config.descontoFornecedorPct / 100) * (1 + config.ipiPct / 100);
    const materialBreakdown: QuoteItemMaterialLine[] = custo.linhas.map((l) => ({
      name: `${l.nome}${l.manual ? " (ajuste manual)" : ""}`,
      color: "Padrão",
      unit: l.unidade === "M²" ? "m²" : l.unidade === "MT" ? "m" : "un",
      quantity: round2(l.quantidade * qtd),
      // Insumo extra não tem desconto/IPI do fornecedor da porta.
      unitCost: l.unitario * (l.extra ? 1 : fatorFornecedor),
      totalCost: l.total * (l.extra ? 1 : fatorFornecedor) * qtd,
    }));
    if (freteFornecedor > 0 && frete) {
      materialBreakdown.push({
        name: `Frete fornecedor (${frete.supplier}) — ${brl(pesoKg)} kg × R$ ${brl(frete.valuePerKg)}/kg`,
        color: "Padrão",
        unit: "un",
        quantity: qtd,
        unitCost: freteFornecedor,
        totalCost: freteFornecedor * qtd,
      });
    }
    materialBreakdown.push(...priced.extraMaterialBreakdown);

    const assemblyBreakdown: QuoteItemAssemblyLine[] = itemMontagens.flatMap((m) => {
      const montagem = montagens.find((mm) => mm.id === m.montagemId);
      return [
        ...(montagem?.insumos || []).map((i) => ({ montagemName: m.name, insumoName: i.name, value: Number(i.value) || 0 })),
        ...(montagem?.labor || []).map((l) => ({
          montagemName: m.name,
          insumoName: `Mão de obra (${l.role})`,
          value: Number(l.total) || 0,
        })),
      ];
    });
    const assemblyCost = assemblyBreakdown.reduce((s, l) => s + l.value, 0);

    const detalhe: string[] = [];
    if (resultado.portaGrande) detalhe.push("⚠ PORTA GRANDE — atenção na produção e instalação");
    resultado.avisos.forEach((a) => detalhe.push(`⚠ ${a}`));
    detalhe.push(
      `Medida: ${formatMedidaAxL(resultado.alturaMm, resultado.larguraMm)} (A × L) · ${qtd} porta(s) · rolo ${resultado.roloMm} mm · ${brl(
        resultado.m2
      )} m² · carga ${brl(resultado.cargaKg)} kg`
    );
    if (regrasEm) detalhe.push(`Regras da Porta de Enrolar de ${fmtDataHora(regrasEm)}`);
    detalhe.push("Composição (por porta):");
    linhas.forEach((l) => {
      detalhe.push(
        `• ${l.nome} — ${qtyFmt(l.quantidade, l.unidade)} ${l.unidade}${l.codigo ? ` (cód. ${l.codigo})` : ""}${
          l.manual ? " ✎ ajuste manual" : ""
        }`
      );
    });
    // Sem valores de custo aqui: o detalhamento interno aparece no pedido
    // para todos (inclusive vendedoras). Os custos ficam só no detalhamento
    // financeiro (materialBreakdown), que é do Admin.
    itemMontagens.forEach((m) => detalhe.push(`Montagem: ${m.name}`));
    if (descricao.trim()) detalhe.push(descricao.trim());

    const materialCost = materialBreakdown.reduce((s, l) => s + l.totalCost, 0);
    const item: QuoteItem = {
      id: `qi-porta-${Date.now()}`,
      productId: config.produtoId,
      productName: nomeParaCliente(resultado.alturaMm, resultado.larguraMm),
      selectedColor: "",
      description: descricaoParaCliente(linhas, resultado.motorKg),
      internalDetail: detalhe.join("\n"),
      // Medida já está no nome — 0 aqui pra não repetir no PDF.
      width: 0,
      height: 0,
      quantity: qtd,
      price: priced.price + montagemTotal,
      cost: priced.cost + assemblyCost,
      materialCost,
      laborCost: priced.laborCost,
      fixedCostValue: priced.fixedCostValue,
      materialBreakdown,
      laborBreakdown: priced.laborBreakdown,
      montagens: itemMontagens.length > 0 ? itemMontagens : undefined,
      assemblyCost: assemblyCost > 0 ? assemblyCost : undefined,
      assemblyBreakdown: assemblyBreakdown.length > 0 ? assemblyBreakdown : undefined,
      extrasPriceTotal: montagemTotal,
      extrasCostTotal: assemblyCost,
      composition: {
        category: "PORTA_ENROLAR",
        notes: descricao.trim() || undefined,
        portaEnrolar: {
          alturaMm: resultado.alturaMm,
          larguraMm: resultado.larguraMm,
          quantidade: qtd,
          opcionais,
          ajustes: ajustes as Record<string, { key?: string; quantidade?: number }>,
          portaGrande: resultado.portaGrande,
          motorKg: Number(linhas.find((l) => l.slot === "motor")?.key.replace("motor_", "")) || resultado.motorKg,
          m2: resultado.m2,
          roloMm: resultado.roloMm,
          pesoFreteKg: pesoKg,
          custoFornecedor: custo.custoFornecedor,
          freteFornecedor,
          regrasEm,
        },
      },
    };

    onCommit(item);
    resetForm();
  };

  const sectionLabel = "block text-xs font-bold text-gray-600 mb-1 uppercase";

  return (
    <div className="mt-6 space-y-5 border border-blue-100 rounded-xl p-4 bg-blue-50/40">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-gray-800">Porta de Enrolar Automática</p>
          <p className="text-xs text-gray-500">Informe só as medidas — a composição é montada sozinha.</p>
        </div>
        {loadingConfig && <span className="text-xs text-gray-400">Carregando regras...</span>}
      </div>

      {!loadingConfig && !config.produtoId && (
        <div className="text-sm text-amber-800 border border-amber-200 bg-amber-50 rounded-lg p-3">
          Falta configurar o produto da porta em <b>Produtos → Porta de Enrolar</b> (margem e custo fixo). Dá pra
          ver a composição, mas não adicionar ao orçamento.
        </div>
      )}

      {editingItem?.composition?.portaEnrolar && regrasEm && editingItem.composition.portaEnrolar.regrasEm !== regrasEm && (
        <div className="text-sm text-blue-800 border border-blue-200 bg-blue-50 rounded-lg p-3">
          Esta porta foi calculada com as regras de{" "}
          <b>{fmtDataHora(editingItem.composition.portaEnrolar.regrasEm) === "-" ? "antes do registro de data" : fmtDataHora(editingItem.composition.portaEnrolar.regrasEm)}</b>.
          Ao clicar em <b>Salvar alteração</b>, ela é recalculada com as regras atuais ({fmtDataHora(regrasEm)}).
        </div>
      )}

      {/* 1. MEDIDAS */}
      <div>
        <label className={sectionLabel}>1. Medidas</label>
        <div className="grid grid-cols-12 gap-2 text-center text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">
          <div className="col-span-4">Altura (mm)</div>
          <div className="col-span-4">Largura (mm)</div>
          <div className="col-span-2">Qtd</div>
          <div className="col-span-2">M²</div>
        </div>
        <div className="grid grid-cols-12 gap-2 items-center">
          <input
            type="number"
            min={0}
            value={alturaMm || ""}
            onChange={(e) => setAlturaMm(Number(e.target.value) || 0)}
            className="col-span-4 h-10 px-3 border rounded-lg bg-primary-600 text-white border-primary-500 font-bold text-center placeholder-blue-200"
            placeholder="0000"
          />
          <input
            type="number"
            min={0}
            value={larguraMm || ""}
            onChange={(e) => setLarguraMm(Number(e.target.value) || 0)}
            className="col-span-4 h-10 px-3 border rounded-lg bg-primary-600 text-white border-primary-500 font-bold text-center placeholder-blue-200"
            placeholder="0000"
          />
          <input
            type="number"
            min={1}
            value={quantidade}
            onChange={(e) => setQuantidade(Math.max(1, parseInt(e.target.value) || 1))}
            className="col-span-2 h-10 px-1 border rounded-lg bg-primary-600 text-white border-primary-500 font-bold text-center"
          />
          <div className="col-span-2 h-10 flex items-center justify-center border rounded-lg bg-primary-600 text-white font-bold border-primary-500">
            {resultado ? brl(resultado.m2) : "0,00"}
          </div>
        </div>
        {(alturaMm < 0 || larguraMm < 0) && <p className="text-xs text-red-600 mt-1">As medidas devem ser maiores que zero.</p>}
      </div>

      {/* 2. RESUMO DO CÁLCULO */}
      {resultado && (
        <div className="space-y-2">
          <label className={sectionLabel}>2. Resumo do cálculo</label>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-gray-800">
              {formatMedidaAxL(resultado.alturaMm, resultado.larguraMm)} (A × L)
            </span>
            {resultado.portaGrande && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-800 border border-orange-300">
                PORTA GRANDE
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              ["Rolo", `${resultado.roloMm} mm`],
              ["M²", brl(resultado.m2)],
              ["Carga", `${brl(resultado.cargaKg)} kg`],
              ["Motor", `${resultado.motorKg} kg`],
              ["Eixo / testeira", `${resultado.eixo.nome.replace("Eixo de tubo redondo ", "")} · ${resultado.testeira.split(" – ")[0]}`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-gray-200 bg-white px-3 py-2">
                <span className="block text-[10px] font-bold text-gray-500 uppercase">{k}</span>
                <span className="text-sm font-bold text-gray-900">{v}</span>
              </div>
            ))}
          </div>
          {resultado.cargaAcimaDoMaximo && (
            <div className="text-sm font-semibold text-red-700 border border-red-300 bg-red-50 rounded-lg p-3">
              {resultado.avisos[0]}
            </div>
          )}
          {resultado.avisos
            .filter((a) => !a.startsWith("Carga"))
            .map((a) => (
              <div key={a} className="text-xs text-amber-800 border border-amber-200 bg-amber-50 rounded-lg px-3 py-2">
                {a}
              </div>
            ))}
        </div>
      )}
      {calc.erro && <div className="text-sm text-red-600">{calc.erro}</div>}

      {/* 3. COMPOSIÇÃO — aba fechada, só para Admin (tem custos) */}
      {resultado && isAdmin && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <button
              type="button"
              onClick={() => setShowComposicao((v) => !v)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-semibold ${
                showComposicao ? "bg-primary-600 text-white border-primary-600" : "bg-white text-primary-700 border-primary-300 hover:bg-primary-50"
              }`}
            >
              <span>{showComposicao ? "▾" : "▸"}</span>
              Ver detalhamento dos materiais
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${showComposicao ? "bg-white/20" : "bg-primary-100"}`}>ADMIN</span>
            </button>
            <div className="flex items-center gap-3">
              {temAjuste && (
                <button
                  type="button"
                  onClick={() => setAjustes({})}
                  className="text-xs font-semibold text-primary-700 hover:underline"
                >
                  ↺ Restaurar cálculo automático
                </button>
              )}
              {!showComposicao && (
                <span className="text-xs text-gray-500">
                  Custo por porta: <b>R$ {brl(custoPorta)}</b>
                </span>
              )}
            </div>
          </div>

          {showComposicao && (
            <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
              <table className="w-full text-sm min-w-[640px]">
                <thead className="bg-gray-50 text-[11px] uppercase text-gray-500">
                  <tr>
                    <th className="px-2 py-2 text-left">Item</th>
                    <th className="px-2 py-2 text-center w-12">Un</th>
                    <th className="px-2 py-2 text-center w-24">Qtd</th>
                    <th className="px-2 py-2 text-right w-24">Unitário</th>
                    <th className="px-2 py-2 text-right w-24">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {custo.linhas.map((l) => {
                    const trocas = opcoesDeTroca(config, l);
                    return (
                      <tr key={l.slot} className={`border-t ${l.manual ? "bg-amber-50" : ""}`}>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center gap-1.5">
                            {l.manual && (
                              <span title={`Alterado à mão (automático: ${l.automatico?.key} · ${l.automatico?.quantidade})`}>
                                <Icon className="w-3.5 h-3.5 text-amber-600 shrink-0">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                                </Icon>
                              </span>
                            )}
                            {trocas.length > 1 ? (
                              <select
                                value={l.key}
                                onChange={(e) => setAjuste(l.slot, { key: e.target.value })}
                                className="w-full h-8 px-1 border rounded text-gray-900 text-xs"
                              >
                                {trocas.map((t) => (
                                  <option key={t.key} value={t.key}>{t.nome}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-gray-800 text-xs">{l.nome}</span>
                            )}
                          </div>
                          {l.semPreco && <span className="text-[10px] font-semibold text-amber-700">sem preço em Matéria Prima</span>}
                        </td>
                        <td className="px-2 py-1.5 text-center text-xs text-gray-500">{l.unidade}</td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            step={l.unidade === "UN" ? 1 : 0.01}
                            min={0}
                            value={l.quantidade}
                            onChange={(e) => setAjuste(l.slot, { quantidade: Number(e.target.value) || 0 })}
                            className="w-full h-8 px-1 border rounded text-gray-900 text-xs text-center"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right text-xs text-gray-700">{brl(l.unitario)}</td>
                        <td className="px-2 py-1.5 text-right text-xs font-semibold text-gray-900">{brl(l.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="text-xs">
                  <tr className="border-t"><td colSpan={4} className="px-2 py-1 text-right text-gray-500">Total bruto</td><td className="px-2 py-1 text-right font-semibold">{brl(custo.totalBruto)}</td></tr>
                  <tr><td colSpan={4} className="px-2 py-1 text-right text-gray-500">Desconto ({config.descontoFornecedorPct}%)</td><td className="px-2 py-1 text-right">− {brl(custo.desconto)}</td></tr>
                  <tr><td colSpan={4} className="px-2 py-1 text-right text-gray-500">Impostos / IPI ({config.ipiPct}%)</td><td className="px-2 py-1 text-right">+ {brl(custo.impostos)}</td></tr>
                  <tr><td colSpan={4} className="px-2 py-1 text-right font-bold text-gray-700">Custo do fornecedor</td><td className="px-2 py-1 text-right font-bold">{brl(custo.custoFornecedor)}</td></tr>
                  {custo.custoInsumosExtras > 0 && (
                    <tr><td colSpan={4} className="px-2 py-1 text-right text-gray-500">Insumos extras (sem desconto/IPI)</td><td className="px-2 py-1 text-right">+ {brl(custo.custoInsumosExtras)}</td></tr>
                  )}
                  <tr>
                    <td colSpan={4} className="px-2 py-1 text-right text-gray-500">
                      {frete ? `Frete fornecedor (${brl(pesoKg)} kg × R$ ${brl(frete.valuePerKg)}/kg)` : "Frete fornecedor (não configurado)"}
                    </td>
                    <td className="px-2 py-1 text-right">+ {brl(freteFornecedor)}</td>
                  </tr>
                  <tr className="border-t"><td colSpan={4} className="px-2 py-1 text-right font-bold text-gray-800">Custo por porta</td><td className="px-2 py-1 text-right font-bold text-gray-900">{brl(custoPorta)}</td></tr>
                </tfoot>
              </table>
            </div>
          )}
          <p className="text-[11px] text-gray-400 mt-1">
            Troque um item pelo par ou edite a quantidade — o item alterado fica marcado com o lápis. A composição aparece só no
            detalhamento interno; o cliente vê uma linha só.
          </p>
        </div>
      )}

      {/* 4. OPCIONAIS */}
      <div>
        <label className={sectionLabel}>{resultado ? (isAdmin ? 4 : 3) : 2}. Opcionais</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {OPCIONAIS_INFO.map((o) => {
            const disabled = o.key === "soleiraMetalao" && larguraMm >= config.limiteLarguraMm;
            return (
              <label
                key={o.key}
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm bg-white ${
                  opcionais[o.key] || disabled ? "border-primary-300" : "border-gray-200"
                } ${disabled ? "opacity-60" : "cursor-pointer"}`}
              >
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={disabled ? true : opcionais[o.key]}
                  disabled={disabled}
                  onChange={(e) => setOpcionais((prev) => ({ ...prev, [o.key]: e.target.checked }))}
                />
                <span>
                  <span className="text-gray-800">{o.label}</span>
                  <span className="block text-[11px] text-gray-400">
                    {disabled ? `obrigatória nesta largura (≥ ${config.limiteLarguraMm} mm) — já incluída` : o.hint}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* 5. MONTAGEM */}
      <div>
        <label className={sectionLabel}>{resultado ? (isAdmin ? 5 : 4) : 3}. Montagem</label>
        <div className="flex gap-2">
          <select
            value={selectedMontagemId}
            onChange={(e) => setSelectedMontagemId(e.target.value)}
            className="flex-1 h-11 px-3 border rounded-lg text-gray-900"
          >
            <option value="">Selecione uma montagem (opcional)</option>
            {montagensPortao.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} — R$ {brl(m.price)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={addMontagem}
            disabled={!selectedMontagemId}
            className="px-4 h-11 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-50"
          >
            + Adicionar
          </button>
        </div>
        {montagensPortao.length === 0 && (
          <p className="text-xs text-gray-400 mt-1">
            Nenhuma montagem da categoria "Portas Automáticas de Enrolar" ainda. Cadastre em Montagens (com os insumos, ex.: parafusos).
          </p>
        )}
        {itemMontagens.length > 0 && (
          <div className="mt-2 space-y-1">
            {itemMontagens.map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
                <span className="text-gray-700">{m.name}</span>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-gray-900">R$ {brl(m.price)}</span>
                  <button
                    type="button"
                    onClick={() => setItemMontagens((prev) => prev.filter((x) => x.id !== m.id))}
                    className="text-red-500 hover:text-red-700"
                    title="Remover"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-gray-400 mt-1">O valor da montagem entra dentro do valor da porta — o cliente não vê esse nome.</p>
      </div>

      {/* DESCRIÇÃO */}
      <div>
        <label className={sectionLabel}>Descrição</label>
        <textarea
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          placeholder="Observações sobre a porta (opcional) — fica só no detalhamento interno"
          rows={3}
          className="w-full px-3 py-2 border rounded-lg text-gray-900"
        />
      </div>

      {resultado && (
        <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600">
          <span className="font-bold text-gray-500 uppercase text-[10px] block">O cliente vê</span>
          {nomeParaCliente(resultado.alturaMm, resultado.larguraMm)} — {descricaoParaCliente(linhas, resultado.motorKg)}
          {qtd > 1 ? ` (${qtd} un)` : ""}
        </div>
      )}

      {priced && isAdmin && (
        <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600 grid grid-cols-2 sm:grid-cols-3 gap-1">
          <span>
            Material + frete fornecedor: <b>R$ {brl(custoPorta * qtd)}</b>
          </span>
          <span>
            Mão de obra de instalação:{" "}
            <b>{priced.laborCost > 0 ? `R$ ${brl(priced.laborCost)}` : "não configurada"}</b>
            <span className="block text-[10px] text-gray-400">
              {installHours
                ? `horas de porta acima de ${config.instLimiteLarguraMm / 1000} m de largura`
                : `horas de porta até ${config.instLimiteLarguraMm / 1000} m de largura`}
            </span>
          </span>
          {montagemTotal > 0 && (
            <span>
              Montagem: <b>R$ {brl(montagemTotal)}</b>
            </span>
          )}
        </div>
      )}

      <div className="flex items-center justify-between rounded-xl border border-primary-200 bg-white px-4 py-3">
        <span className="text-sm font-semibold text-gray-600 uppercase">Valor estimado (total)</span>
        <span className="text-xl font-bold text-primary-700">
          {livePrice !== null ? `R$ ${brl(livePrice)}` : resultado ? "Configure o produto" : "Informe as medidas"}
        </span>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleAdd}
          className="px-6 py-3 bg-green-600 hover:bg-green-700 text-white font-bold rounded-lg"
        >
          {editingItem ? "Salvar alteração" : "Adicionar porta de enrolar"}
        </button>
      </div>
    </div>
  );
};

export default PortaEnrolarForm;
