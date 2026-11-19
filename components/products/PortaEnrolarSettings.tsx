// Produtos → Porta de Enrolar: todos os parâmetros do cálculo da porta
// de enrolar automática, a tabela de motores e o vínculo de cada item com a
// Matéria Prima (de onde vem o preço). Nada disso fica fixo no código.
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../services/supabase";
import type { Product } from "../../types";
import { normalizeProductRow, saveProductWithFallback } from "../../utils/productPersistence";
import {
  PORTA_ENROLAR_DEFAULTS,
  PortaEnrolarConfig,
  PortaMotor,
  getPortaCatalogo,
  calcularPortaEnrolar,
  calcularCustoFornecedor,
  horasInstalacaoPorLargura,
  pesoFreteKg,
  REGRAS_EXTRA,
} from "../../utils/portaEnrolar";
import { absorbFixedCost, priceFromMargin } from "../../utils/pricing";
import {
  PORTA_PRODUCT_NAME,
  PortaMaterial,
  SQL_PORTA,
  SupplierFreight,
  createPortaProduct,
  loadPortaConfig,
  loadPortaMaterials,
  loadSupplierFreights,
  savePortaConfig,
  seedPortaMaterials,
  fillMissingPortaPrices,
  loadInstallerHourlyRates,
  setPortaMaterialCost,
  loadCompanyCostRates,
  portaPrecosPorItem,
} from "../../services/portaEnrolarServices";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type NumField = {
  key: keyof PortaEnrolarConfig;
  label: string;
  suffix: string;
};

const PARAMS: NumField[] = [
  { key: "roloPadraoMm", label: "Rolo padrão", suffix: "mm" },
  { key: "roloGrandeMm", label: 'Rolo porta grande / eixo ≥ 6"', suffix: "mm" },
  { key: "motorRoloGrandeKg", label: "Usar rolo grande a partir do motor de", suffix: "kg" },
  { key: "passoLaminaMm", label: "Passo da lâmina", suffix: "mm" },
  { key: "fatorCargaKgM2", label: "Fator de carga", suffix: "kg/m²" },
  { key: "folgaGuiaMm", label: "Folga das guias", suffix: "mm" },
  { key: "folgaTelescopicaMm", label: "Folga da guia telescópica", suffix: "mm" },
  { key: "limiteAlturaMm", label: "Limite de altura (porta alta)", suffix: "mm" },
  { key: "limiteLarguraMm", label: "Limite de largura (porta larga)", suffix: "mm" },
  { key: "limiteChapa20Mm", label: "Largura para chapa 20", suffix: "mm" },
  { key: "qtdCantoneiras", label: "Quantidade de cantoneiras", suffix: "un" },
  { key: "descontoFornecedorPct", label: "Desconto do fornecedor", suffix: "%" },
  { key: "ipiPct", label: "Impostos (IPI)", suffix: "%" },
  { key: "pesoFreteKgM2", label: "Peso p/ frete do fornecedor", suffix: "kg/m²" },
];

const inputCls = "w-full h-10 px-3 border rounded-lg text-gray-900 text-sm";

type Props = {
  /** Produto criado aqui entra na hora na lista de Produtos (sem recarregar). */
  onProductCreated?: (product: Product) => void;
  /** Margem/custo fixo/lucro mínimo alterados aqui — atualiza a lista de Produtos. */
  onProductUpdated?: (product: Product) => void;
};

type PricingFields = {
  margem: string;
  custoFixo: string;
  lucroMinimo: string;
  // Instalação (por porta) — mesmos campos do cadastro de Produto.
  instProfCount: string;
  instProfInstHours: string;
  instProfRate: string;
  instHelpCount: string;
  instHelpInstHours: string;
  instHelpRate: string;
};
const pricingFrom = (p?: Product): PricingFields => ({
  margem: String(p?.desiredProfitMargin ?? 0),
  custoFixo: String(p?.fixedCostRate ?? 0),
  lucroMinimo: String(p?.minProfitValue ?? 0),
  instProfCount: String(p?.instProfCount || 1),
  instProfInstHours: String(p?.instProfInstHours ?? 0),
  instProfRate: String(p?.instProfRate ?? 0),
  instHelpCount: String(p?.instHelpCount || 1),
  instHelpInstHours: String(p?.instHelpInstHours ?? 0),
  instHelpRate: String(p?.instHelpRate ?? 0),
});
const num = (v: string) => Number(String(v).replace(",", ".")) || 0;
/** Campos do produto que esta tela grava (nome da coluna → campo do formulário). */
const PRODUCT_FIELDS: [keyof Product, keyof PricingFields][] = [
  ["desiredProfitMargin", "margem"],
  ["fixedCostRate", "custoFixo"],
  ["minProfitValue", "lucroMinimo"],
  ["instProfCount", "instProfCount"],
  ["instProfInstHours", "instProfInstHours"],
  ["instProfRate", "instProfRate"],
  ["instHelpCount", "instHelpCount"],
  ["instHelpInstHours", "instHelpInstHours"],
  ["instHelpRate", "instHelpRate"],
];

const PortaEnrolarSettings: React.FC<Props> = ({ onProductCreated, onProductUpdated }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [rowId, setRowId] = useState<number | null>(null);
  const [config, setConfig] = useState<PortaEnrolarConfig>(PORTA_ENROLAR_DEFAULTS);
  const [materials, setMaterials] = useState<PortaMaterial[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [pricing, setPricing] = useState<PricingFields>(pricingFrom());
  const [avgRates, setAvgRates] = useState<{ professional: number; helper: number }>({ professional: 0, helper: 0 });
  // Custos da empresa (Financeiro) e a medida de exemplo da simulação.
  const [companyCosts, setCompanyCosts] = useState<{ variable: { name: string; pct: number }[]; globalFixedPct: number }>({
    variable: [],
    globalFixedPct: 20,
  });
  const [simAltura, setSimAltura] = useState(3150);
  const [simLargura, setSimLargura] = useState(4590);
  const setPricingField = (k: keyof PricingFields, v: string) => {
    setPricing((prev) => ({ ...prev, [k]: v }));
    setDirty(true);
  };
  const [freights, setFreights] = useState<SupplierFreight[]>([]);
  const [dirty, setDirty] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | undefined>(undefined);
  // Texto digitado no "Qtd / fator" dos insumos extras (permite "0," no meio da digitação).
  const [fatorInputs, setFatorInputs] = useState<Record<string, string>>({});
  // Custos digitados na tabela (id da matéria-prima → valor). Gravados em
  // Matéria Prima ao clicar em Salvar.
  const [costEdits, setCostEdits] = useState<Record<string, string>>({});

  const loadAll = async () => {
    setLoading(true);
    const [cfg, mats, prods, fr, rates] = await Promise.all([
      loadPortaConfig(),
      loadPortaMaterials(),
      supabase.from("products").select("*"),
      loadSupplierFreights(),
      loadInstallerHourlyRates(),
    ]);
    setAvgRates(rates);
    loadCompanyCostRates().then(setCompanyCosts).catch(() => {});
    setConfig(cfg.config);
    setUpdatedAt(cfg.updatedAt);
    setRowId(cfg.rowId);
    setTableMissing(cfg.tableMissing);
    setMaterials(mats.sort((a, b) => a.name.localeCompare(b.name)));
    const prodList = ((prods.data as any[]) || [])
      .map((row) => normalizeProductRow(row))
      .filter((p) => !p.isUnique)
      .sort((a, b) => a.name.localeCompare(b.name));
    setProducts(prodList);
    setPricing(pricingFrom(prodList.find((p) => p.id === cfg.config.produtoId)));
    setFreights(fr.ok ? fr.data : []);
    setLoading(false);
    setDirty(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const update = (patch: Partial<PortaEnrolarConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const updateMotor = (index: number, patch: Partial<PortaMotor>) => {
    update({ motores: config.motores.map((m, i) => (i === index ? { ...m, ...patch } : m)) });
  };

  const catalogo = useMemo(() => getPortaCatalogo(config), [config]);
  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const naoVinculados = catalogo.filter((i) => !config.materiais[i.key]).length;
  const semCusto = catalogo.filter((i) => {
    const id = config.materiais[i.key];
    return id && !(Number(materialById.get(String(id))?.cost) > 0);
  }).length;

  const handleFillPrices = async () => {
    setSeeding(true);
    const r = await fillMissingPortaPrices(config);
    const mats = await loadPortaMaterials();
    setMaterials(mats.sort((a, b) => a.name.localeCompare(b.name)));
    setSeeding(false);
    alert(
      [
        `Preços gravados: ${r.preenchidos.length}`,
        r.semPrecoInicial.length
          ? `\nSem preço inicial (preencher em Matéria Prima → cor "Padrão"):\n• ${r.semPrecoInicial.join("\n• ")}`
          : "",
        r.erros.length ? `\nErros (me mande esta mensagem):\n${r.erros.join("\n")}` : "",
      ].join("\n")
    );
  };

  const handleSave = async () => {
    const motores = [...config.motores].filter((m) => m.capacidadeKg > 0).sort((a, b) => a.capacidadeKg - b.capacidadeKg);
    if (motores.length === 0) return alert("Cadastre ao menos um motor.");
    if (new Set(motores.map((m) => m.capacidadeKg)).size !== motores.length) {
      return alert("Há dois motores com a mesma capacidade.");
    }
    setSaving(true);
    const toSave = { ...config, motores };
    const r = await savePortaConfig(toSave, rowId);
    if (r.ok) {
      // Margem / custo fixo / lucro mínimo ficam no produto do catálogo (é de
      // lá que o orçamento lê, igual aos demais produtos).
      const produto = products.find((p) => p.id === config.produtoId);
      if (produto) {
        const patch = Object.fromEntries(PRODUCT_FIELDS.map(([col, field]) => [col, num(pricing[field])])) as Partial<Product>;
        const changed = PRODUCT_FIELDS.some(([col]) => Number(patch[col] || 0) !== Number(produto[col] || 0));
        if (changed) {
          const pr = await saveProductWithFallback("update", patch as Record<string, unknown>, produto.id);
          if (!pr.ok) {
            setSaving(false);
            return alert(`Regras salvas, mas não foi possível salvar a margem/instalação do produto: ${(pr.error as any)?.message || "erro"}`);
          }
          const ignored = (pr.removedColumns || []).filter((c: string) => c.startsWith("inst"));
          if (ignored.length > 0) {
            alert(`A tabela de produtos não tem as colunas de instalação (${ignored.join(", ")}) — horas/pessoas não foram gravadas.`);
          }
          const updated = { ...produto, ...patch };
          setProducts((prev) => prev.map((p) => (p.id === produto.id ? updated : p)));
          onProductUpdated?.(updated);
        }
      }
    }
    // Custos editados na tabela → Matéria Prima (variação "Padrão").
    const costErrors: string[] = [];
    if (r.ok) {
      const entries = (Object.entries(costEdits) as [string, string][]).filter(([id, v]) => {
        const mat = materials.find((m) => m.id === id);
        return v.trim() !== "" && num(v) !== Number(mat?.rawCost || 0);
      });
      for (const [id, v] of entries) {
        const cr = await setPortaMaterialCost(id, num(v));
        if (!cr.ok) {
          const name = materials.find((m) => m.id === id)?.name || id;
          costErrors.push(`${name}: ${(cr as { message: string }).message}`);
        }
      }
      if (entries.length > 0) {
        const mats = await loadPortaMaterials();
        setMaterials(mats.sort((a, b) => a.name.localeCompare(b.name)));
      }
      setCostEdits({});
    }
    setSaving(false);
    if (costErrors.length > 0) {
      alert(`Regras salvas, mas alguns custos não foram gravados (me mande esta mensagem):\n${costErrors.join("\n")}`);
    }
    if (!r.ok) return alert(`Não foi possível salvar: ${r.message}\n\nSe a tabela não existe, rode no Supabase o arquivo ${SQL_PORTA}.`);
    setRowId(r.rowId);
    setUpdatedAt(new Date().toISOString());
    setConfig(toSave);
    setDirty(false);
    alert("Configuração da porta de enrolar salva.");
  };

  const handleSeed = async () => {
    if (!window.confirm(
      `Cadastrar em Matéria Prima os ${naoVinculados} itens da porta que ainda não estão vinculados?\n\n` +
        "Itens com o mesmo nome já cadastrado são só vinculados (não duplica). Os novos entram com o preço bruto do fornecedor."
    )) return;
    setSeeding(true);
    const r = await seedPortaMaterials(config, materials);
    const mats = await loadPortaMaterials();
    setMaterials(mats.sort((a, b) => a.name.localeCompare(b.name)));
    setSeeding(false);
    update({ materiais: r.materiais });
    alert(
      [
        `Criados: ${r.criados.length}`,
        `Vinculados a materiais existentes: ${r.vinculados.length}`,
        r.erros.length ? `Erros:\n${r.erros.join("\n")}` : "",
        "\nClique em Salvar para gravar os vínculos.",
      ].join("\n")
    );
  };

  const handleCreateProduct = async () => {
    // Já existe (ex.: criado antes)? Só seleciona, pra não duplicar.
    const existing = products.find((p) => p.name.trim().toUpperCase() === PORTA_PRODUCT_NAME.toUpperCase());
    if (existing) {
      update({ produtoId: existing.id });
      setPricing(pricingFrom(existing));
      return;
    }
    const r = await createPortaProduct();
    if ("message" in r) return alert(`Não foi possível criar o produto: ${r.message}`);
    setProducts((prev) => [...prev, r.product]);
    setPricing(pricingFrom(r.product));
    onProductCreated?.(r.product);
    update({ produtoId: r.product.id });
    alert(`Produto "${PORTA_PRODUCT_NAME}" criado com margem de 20%. Ajuste a margem aqui se quiser e clique em Salvar.`);
  };

  // ── Simulação: como o preço de uma porta se forma, com TODOS os custos ──
  // Mesma conta do orçamento: (material + frete fornecedor + instalação)
  // → absorve custo fixo → divide por (1 − despesas variáveis − margem),
  // com o piso de lucro mínimo.
  const simulacao = useMemo(() => {
    if (!(simAltura > 0) || !(simLargura > 0)) return null;
    let r;
    try {
      r = calcularPortaEnrolar({ alturaMm: simAltura, larguraMm: simLargura }, config);
    } catch {
      return null;
    }
    const precos = portaPrecosPorItem(config, materials);
    (Object.entries(costEdits) as [string, string][]).forEach(([id, v]) => {
      Object.entries(config.materiais).forEach(([key, matId]) => {
        if (String(matId) === id && String(v).trim() !== "") precos[key] = num(v);
      });
    });
    const custo = calcularCustoFornecedor(r.linhas, precos, config);
    const frete = freights.find((x) => x.id === config.freteFornecedorId);
    const freteValor = frete ? pesoFreteKg(r.m2, config) * frete.valuePerKg : 0;
    const horas = horasInstalacaoPorLargura(r.larguraMm, config);
    const inst = (c: keyof PricingFields, h: keyof PricingFields, rt: keyof PricingFields, override?: number) => {
      const hours = override ?? num(pricing[h]);
      return hours > 0 && num(pricing[rt]) > 0 ? (num(pricing[c]) || 1) * hours * num(pricing[rt]) : 0;
    };
    const instalacao =
      inst("instProfCount", "instProfInstHours", "instProfRate", horas?.prof) +
      inst("instHelpCount", "instHelpInstHours", "instHelpRate", horas?.ajud);
    const custoTotal = custo.custoMaterial + freteValor + instalacao;
    const fixoPct = num(pricing.custoFixo) > 0 ? num(pricing.custoFixo) : companyCosts.globalFixedPct;
    const { costWithFixed, fixedCostValue } = absorbFixedCost(custoTotal, fixoPct);
    const varPct = companyCosts.variable.reduce((acc, v) => acc + v.pct, 0);
    const preco = priceFromMargin(costWithFixed, varPct, num(pricing.margem), num(pricing.lucroMinimo));
    const variaveis = companyCosts.variable.map((v) => ({ ...v, valor: (preco * v.pct) / 100 }));
    const lucro = preco - custoTotal - fixedCostValue - variaveis.reduce((acc, v) => acc + v.valor, 0);
    return {
      r,
      custo,
      freteValor,
      instalacao,
      custoTotal,
      fixoPct,
      fixedCostValue,
      variaveis,
      preco,
      lucro,
      usouLucroMinimo:
        num(pricing.lucroMinimo) > 0 &&
        priceFromMargin(costWithFixed, varPct, num(pricing.margem), 0) * (num(pricing.margem) / 100) < num(pricing.lucroMinimo),
    };
  }, [simAltura, simLargura, config, materials, costEdits, freights, pricing, companyCosts]);

  if (loading) return <p className="text-sm text-gray-400">Carregando...</p>;

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">Porta de Enrolar Automática</h2>
          <p className="text-sm text-gray-500">Regras do cálculo automático usado no orçamento (card Portas Automáticas de Enrolar).</p>
          <p className="text-xs text-gray-400 mt-0.5">
            {updatedAt
              ? `Última alteração: ${new Date(updatedAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} — vale para orçamentos feitos ou editados a partir daí.`
              : "Ainda não salvo."}
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving || tableMissing}
          className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-60"
        >
          {saving ? "Salvando..." : dirty ? "Salvar alterações" : "Salvar"}
        </button>
      </div>

      {tableMissing && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          A tabela de configuração ainda não existe. Rode no Supabase (SQL Editor) o arquivo <b>{SQL_PORTA}</b> e
          recarregue esta página. Enquanto isso, o orçamento usa os valores padrão.
        </div>
      )}

      {/* PARÂMETROS */}
      <section className="rounded-xl border p-4">
        <h3 className="text-sm font-bold text-gray-600 uppercase mb-3">Parâmetros</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {PARAMS.map((f) => (
            <label key={f.key} className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">{f.label}</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="any"
                  value={Number(config[f.key] as number)}
                  onChange={(e) => update({ [f.key]: Number(e.target.value) || 0 } as Partial<PortaEnrolarConfig>)}
                  className={inputCls}
                />
                <span className="text-xs text-gray-500 w-12 shrink-0">{f.suffix}</span>
              </div>
            </label>
          ))}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
          {(["faixaAlturaMm", "faixaLarguraMm"] as const).flatMap((k) =>
            [0, 1].map((i) => (
              <label key={`${k}${i}`} className="block">
                <span className="block text-xs font-semibold text-gray-600 mb-1">
                  {k === "faixaAlturaMm" ? "Altura" : "Largura"} testada {i === 0 ? "mín." : "máx."} (mm)
                </span>
                <input
                  type="number"
                  value={config[k][i]}
                  onChange={(e) => {
                    const next: [number, number] = [...config[k]] as [number, number];
                    next[i] = Number(e.target.value) || 0;
                    update({ [k]: next } as Partial<PortaEnrolarConfig>);
                  }}
                  className={inputCls}
                />
              </label>
            ))
          )}
        </div>
      </section>

      {/* PRODUTO E FRETE */}
      <section className="rounded-xl border p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <h3 className="text-sm font-bold text-gray-600 uppercase mb-1">Preço de venda</h3>
          <p className="text-xs text-gray-500 mb-2">
            Mesma formação de preço dos demais produtos. Os valores ficam guardados no produto abaixo (que aparece na
            lista de Produtos).
          </p>
          <select
            value={config.produtoId || ""}
            onChange={(e) => {
              update({ produtoId: e.target.value || undefined });
              setPricing(pricingFrom(products.find((p) => p.id === e.target.value)));
            }}
            className={inputCls}
          >
            <option value="">Selecione o produto</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          {!config.produtoId && (
            <button type="button" onClick={handleCreateProduct} className="mt-2 text-sm font-semibold text-primary-700 hover:underline">
              + Criar produto "{PORTA_PRODUCT_NAME}" (margem 20%)
            </button>
          )}
          {config.produtoId && (
            <div className="grid grid-cols-3 gap-2 mt-3">
              {(
                [
                  ["margem", "Margem de lucro", "%"],
                  ["custoFixo", "Custo fixo", "%"],
                  ["lucroMinimo", "Lucro mínimo", "R$"],
                ] as const
              ).map(([k, label, suf]) => (
                <label key={k} className="block">
                  <span className="block text-xs font-semibold text-gray-600 mb-1">
                    {label} ({suf})
                  </span>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    value={pricing[k]}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPricing((prev) => ({ ...prev, [k]: v }));
                      setDirty(true);
                    }}
                    className={inputCls}
                  />
                </label>
              ))}
              <p className="col-span-3 text-[11px] text-gray-400">
                Custo fixo 0 = usa o percentual geral da empresa. Lucro mínimo 0 = sem piso.
              </p>
            </div>
          )}
        </div>
        <div>
          <h3 className="text-sm font-bold text-gray-600 uppercase mb-1">Frete do fornecedor (FOB)</h3>
          <p className="text-xs text-gray-500 mb-2">
            Custo = peso estimado (m² × {config.pesoFreteKgM2} kg/m²) × R$/kg do cadastro em Frete → Frete de Fornecedor.
          </p>
          <select
            value={config.freteFornecedorId || ""}
            onChange={(e) => update({ freteFornecedorId: e.target.value || undefined })}
            className={inputCls}
          >
            <option value="">Sem frete de fornecedor</option>
            {freights.map((f) => (
              <option key={f.id} value={f.id}>
                {f.supplier}{f.city ? ` — ${f.city}` : ""} ({money(f.valuePerKg)}/kg)
              </option>
            ))}
          </select>
          {freights.length === 0 && (
            <p className="text-xs text-gray-400 mt-1">Cadastre em Frete → Frete de Fornecedor.</p>
          )}
        </div>
      </section>

      {/* INSTALAÇÃO — pessoas × horas × valor/h, por porta. Gravado no
          produto (mesmos campos de Produtos → Instalação) e somado no custo
          da porta pela formação de preço de sempre. */}
      {config.produtoId && (
        <section className="rounded-xl border p-4">
          <h3 className="text-sm font-bold text-gray-600 uppercase mb-1">Instalação (por porta)</h3>
          <p className="text-xs text-gray-500 mb-3">
            Quantas pessoas e quantas horas leva para instalar uma porta. Porta mais larga que o limite usa as horas da
            segunda coluna. Entra no custo da porta junto com o material.
          </p>
          <label className="flex items-center gap-2 mb-3 text-xs font-semibold text-gray-600">
            Limite de largura
            <input
              type="number"
              min={0}
              step={100}
              value={config.instLimiteLarguraMm}
              onChange={(e) => update({ instLimiteLarguraMm: Number(e.target.value) || 0 })}
              className={`${inputCls} w-28`}
            />
            mm
            <span className="font-normal text-gray-400">(até este valor = porta menor; acima = porta maior)</span>
          </label>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="text-left text-xs text-gray-500 uppercase">
                  <th className="pb-2 pr-2 w-28" />
                  <th className="pb-2 pr-2">Qtd pessoas</th>
                  <th className="pb-2 pr-2">Horas — até {(config.instLimiteLarguraMm / 1000).toLocaleString("pt-BR")} m</th>
                  <th className="pb-2 pr-2">Horas — acima de {(config.instLimiteLarguraMm / 1000).toLocaleString("pt-BR")} m</th>
                  <th className="pb-2 pr-2">Valor/h (R$)</th>
                  <th className="pb-2 text-right">Total (até / acima)</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Profissional", "instProfCount", "instProfInstHours", "instProfRate", avgRates.professional, "instHorasProfGrande"],
                    ["Ajudante", "instHelpCount", "instHelpInstHours", "instHelpRate", avgRates.helper, "instHorasAjudGrande"],
                  ] as const
                ).map(([label, countK, hoursK, rateK, avg, bigK]) => {
                  const hours = num(pricing[hoursK]);
                  const bigHours = Number(config[bigK]) > 0 ? Number(config[bigK]) : hours;
                  const rate = num(pricing[rateK]);
                  const count = num(pricing[countK]) || 1;
                  const total = hours > 0 && rate > 0 ? count * hours * rate : 0;
                  const totalBig = bigHours > 0 && rate > 0 ? count * bigHours * rate : 0;
                  return (
                    <tr key={label} className="border-t">
                      <td className="pr-2 py-2 font-semibold text-gray-700">{label}</td>
                      <td className="pr-2 py-2">
                        <input type="number" min={0} step={1} value={pricing[countK]} onChange={(e) => setPricingField(countK, e.target.value)} className={inputCls} />
                      </td>
                      <td className="pr-2 py-2">
                        <input type="number" min={0} step="0.5" value={pricing[hoursK]} onChange={(e) => setPricingField(hoursK, e.target.value)} className={inputCls} />
                      </td>
                      <td className="pr-2 py-2">
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          value={Number(config[bigK]) || ""}
                          placeholder="mesmas horas"
                          onChange={(e) => update({ [bigK]: Number(e.target.value) || 0 } as Partial<PortaEnrolarConfig>)}
                          className={inputCls}
                        />
                      </td>
                      <td className="pr-2 py-2">
                        <input type="number" min={0} step="0.01" value={pricing[rateK]} onChange={(e) => setPricingField(rateK, e.target.value)} className={inputCls} />
                        {avg > 0 && (
                          <button
                            type="button"
                            onClick={() => setPricingField(rateK, String(avg))}
                            className="text-[10px] text-blue-600 hover:underline"
                            title="Custo médio por hora da equipe (Funcionários)"
                          >
                            taxa média ({money(avg)})
                          </button>
                        )}
                      </td>
                      <td className="py-2 text-right font-semibold text-gray-900 whitespace-nowrap">
                        {money(total)} <span className="text-gray-400 font-normal">/</span> {money(totalBig)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(() => {
            const t = (c: keyof PricingFields, h: keyof PricingFields, r: keyof PricingFields) =>
              num(pricing[h]) > 0 && num(pricing[r]) > 0 ? (num(pricing[c]) || 1) * num(pricing[h]) * num(pricing[r]) : 0;
            const big = (c: keyof PricingFields, h: keyof PricingFields, r: keyof PricingFields, bigH: number) => {
              const hours = bigH > 0 ? bigH : num(pricing[h]);
              return hours > 0 && num(pricing[r]) > 0 ? (num(pricing[c]) || 1) * hours * num(pricing[r]) : 0;
            };
            const total =
              t("instProfCount", "instProfInstHours", "instProfRate") + t("instHelpCount", "instHelpInstHours", "instHelpRate");
            const totalBig =
              big("instProfCount", "instProfInstHours", "instProfRate", config.instHorasProfGrande) +
              big("instHelpCount", "instHelpInstHours", "instHelpRate", config.instHorasAjudGrande);
            return (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex items-center justify-between rounded-lg bg-blue-50 border border-blue-100 px-4 py-2">
                  <span className="text-sm font-semibold text-primary-700">Instalação — porta até {(config.instLimiteLarguraMm / 1000).toLocaleString("pt-BR")} m</span>
                  <span className="text-base font-bold text-primary-700">{money(total)}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-blue-50 border border-blue-100 px-4 py-2">
                  <span className="text-sm font-semibold text-primary-700">Instalação — porta acima de {(config.instLimiteLarguraMm / 1000).toLocaleString("pt-BR")} m</span>
                  <span className="text-base font-bold text-primary-700">{money(totalBig)}</span>
                </div>
              </div>
            );
          })()}
          <p className="text-[11px] text-gray-400 mt-2">
            Clique em Salvar no topo para gravar. Também aparece em Produtos → Porta de Enrolar Automática → Instalação.
          </p>
        </section>
      )}

      {/* SIMULAÇÃO DE PREÇO — todos os custos da empresa */}
      {config.produtoId && (
        <section className="rounded-xl border p-4">
          <h3 className="text-sm font-bold text-gray-600 uppercase mb-1">Simulação de preço (todos os custos)</h3>
          <p className="text-xs text-gray-500 mb-3">
            Como o preço de uma porta se forma, com a mesma conta do orçamento. Despesas variáveis (impostos, comissão,
            taxa de cartão…) vêm de Financeiro; o custo fixo vem do campo acima (0 = geral da empresa,{" "}
            {companyCosts.globalFixedPct.toLocaleString("pt-BR")}%).
          </p>
          <div className="flex flex-wrap items-end gap-3 mb-3">
            <label className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">Altura (mm)</span>
              <input
                type="number"
                min={0}
                value={simAltura || ""}
                onChange={(e) => setSimAltura(Number(e.target.value) || 0)}
                className={inputCls + " w-28"}
              />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">Largura (mm)</span>
              <input
                type="number"
                min={0}
                value={simLargura || ""}
                onChange={(e) => setSimLargura(Number(e.target.value) || 0)}
                className={inputCls + " w-28"}
              />
            </label>
            {simulacao && (
              <span className="text-xs text-gray-500 pb-2">
                {simulacao.r.m2.toLocaleString("pt-BR")} m² · motor {simulacao.r.motorKg} kg
                {simulacao.r.portaGrande ? " · PORTA GRANDE" : ""}
              </span>
            )}
          </div>
          {simulacao ? (
            <table className="w-full text-sm max-w-xl">
              <tbody>
                {/* Material aberto em bruto / desconto / IPI — o IPI é imposto
                    da COMPRA (cobrado pelo fornecedor, vira custo); o
                    "Imposto" mais abaixo é o da VENDA (Financeiro). */}
                {(
                  [
                    ["Material — preço bruto do fornecedor", simulacao.custo.totalBruto, ""],
                    [`(−) Desconto do fornecedor (${config.descontoFornecedorPct}%)`, -simulacao.custo.desconto, ""],
                    [`(+) IPI na compra do fornecedor (${config.ipiPct}%)`, simulacao.custo.impostos, "imposto da compra — vira custo"],
                    ...(simulacao.custo.custoInsumosExtras > 0
                      ? ([["Insumos extras (parafusos etc.)", simulacao.custo.custoInsumosExtras, "sem desconto/IPI do fornecedor"]] as [string, number, string][])
                      : []),
                  ] as [string, number, string][]
                ).map(([label, v, hint]) => (
                  <tr key={label} className="border-t">
                    <td className="py-1.5 text-gray-700">
                      {label}
                      {hint && <span className="block text-[10px] text-gray-400">{hint}</span>}
                    </td>
                    <td className={`py-1.5 text-right ${v < 0 ? "text-red-600" : ""}`}>{money(v)}</td>
                    <td className="py-1.5 text-right text-xs text-gray-400 w-16">
                      {simulacao.preco ? ((v / simulacao.preco) * 100).toFixed(1).replace(".", ",") + "%" : ""}
                    </td>
                  </tr>
                ))}
                <tr className="border-t">
                  <td className="py-1.5 text-gray-700">Frete do fornecedor</td>
                  <td className="py-1.5 text-right">{money(simulacao.freteValor)}</td>
                  <td className="py-1.5 text-right text-xs text-gray-400">{simulacao.preco ? ((simulacao.freteValor / simulacao.preco) * 100).toFixed(1).replace(".", ",") + "%" : ""}</td>
                </tr>
                <tr className="border-t">
                  <td className="py-1.5 text-gray-700">Mão de obra de instalação</td>
                  <td className="py-1.5 text-right">{money(simulacao.instalacao)}</td>
                  <td className="py-1.5 text-right text-xs text-gray-400">{simulacao.preco ? ((simulacao.instalacao / simulacao.preco) * 100).toFixed(1).replace(".", ",") + "%" : ""}</td>
                </tr>
                <tr className="border-t font-semibold bg-gray-50">
                  <td className="py-1.5">= Custo da porta (CMV)</td>
                  <td className="py-1.5 text-right">{money(simulacao.custoTotal)}</td>
                  <td className="py-1.5 text-right text-xs text-gray-500">{simulacao.preco ? ((simulacao.custoTotal / simulacao.preco) * 100).toFixed(1).replace(".", ",") + "%" : ""}</td>
                </tr>
                <tr className="border-t">
                  <td className="py-1.5 text-gray-700">Custos fixos ({simulacao.fixoPct.toLocaleString("pt-BR")}%)</td>
                  <td className="py-1.5 text-right">{money(simulacao.fixedCostValue)}</td>
                  <td className="py-1.5 text-right text-xs text-gray-400">{simulacao.preco ? ((simulacao.fixedCostValue / simulacao.preco) * 100).toFixed(1).replace(".", ",") + "%" : ""}</td>
                </tr>
                {simulacao.variaveis.map((v) => (
                  <tr key={v.name} className="border-t">
                    <td className="py-1.5 text-gray-700">
                      {v.name} ({v.pct.toLocaleString("pt-BR")}%)
                      <span className="block text-[10px] text-gray-400">sobre o preço de venda (Financeiro)</span>
                    </td>
                    <td className="py-1.5 text-right">{money(v.valor)}</td>
                    <td className="py-1.5 text-right text-xs text-gray-400">{v.pct.toLocaleString("pt-BR")}%</td>
                  </tr>
                ))}
                {simulacao.variaveis.length === 0 && (
                  <tr className="border-t">
                    <td colSpan={3} className="py-1.5 text-xs text-amber-700">
                      Nenhuma despesa variável em % cadastrada em Financeiro (impostos, comissão, cartão).
                    </td>
                  </tr>
                )}
                <tr className="border-t text-green-700 font-semibold">
                  <td className="py-1.5">Lucro {simulacao.usouLucroMinimo ? "(lucro mínimo)" : "(" + num(pricing.margem) + "%)"}</td>
                  <td className="py-1.5 text-right">{money(simulacao.lucro)}</td>
                  <td className="py-1.5 text-right text-xs">{simulacao.preco ? ((simulacao.lucro / simulacao.preco) * 100).toFixed(1).replace(".", ",") + "%" : ""}</td>
                </tr>
                <tr className="border-t-2 border-primary-300 font-bold text-primary-700 bg-blue-50">
                  <td className="py-2">= Preço de venda</td>
                  <td className="py-2 text-right">{money(simulacao.preco)}</td>
                  <td className="py-2 text-right text-xs">100%</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="text-xs text-gray-400">Informe uma medida para simular.</p>
          )}
          {simulacao && simulacao.custo.itensSemPreco.length > 0 && (
            <p className="text-[11px] text-amber-700 mt-2">
              Itens sem custo nesta medida (entram como zero): {simulacao.custo.itensSemPreco.join(", ")}.
            </p>
          )}
          <p className="text-[11px] text-gray-400 mt-2">
            No orçamento real a taxa de cartão pode variar com a forma de pagamento escolhida.
          </p>
        </section>
      )}

      {/* EIXOS */}
      <section className="rounded-xl border p-4">
        <h3 className="text-sm font-bold text-gray-600 uppercase mb-3">Eixos</h3>
        <div className="space-y-2">
          {config.eixos.map((e, i) => (
            <div key={e.id} className="grid gap-2" style={{ gridTemplateColumns: "80px 1fr 120px" }}>
              <input value={e.id} disabled className={`${inputCls} bg-gray-100`} title="Identificador" />
              <input
                value={e.nome}
                onChange={(ev) => update({ eixos: config.eixos.map((x, j) => (j === i ? { ...x, nome: ev.target.value } : x)) })}
                className={inputCls}
              />
              <input
                value={e.codigo || ""}
                placeholder="Código"
                onChange={(ev) => update({ eixos: config.eixos.map((x, j) => (j === i ? { ...x, codigo: ev.target.value } : x)) })}
                className={inputCls}
              />
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            const id = window.prompt('Identificador do novo eixo (ex.: 10 para 10")');
            if (!id) return;
            const safe = id.trim().replace(/[^0-9a-zA-Z]+/g, "_");
            if (config.eixos.some((e) => e.id === safe)) return alert("Já existe um eixo com esse identificador.");
            update({ eixos: [...config.eixos, { id: safe, nome: `Eixo de tubo redondo ${id}"` }] });
          }}
          className="mt-2 text-sm font-semibold text-primary-700 hover:underline"
        >
          + Adicionar eixo
        </button>
      </section>

      {/* MOTORES */}
      <section className="rounded-xl border p-4 overflow-x-auto">
        <h3 className="text-sm font-bold text-gray-600 uppercase mb-3">Tabela de motores</h3>
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="text-left text-xs text-gray-500 uppercase">
              <th className="pb-2 pr-2">Motor (kg)</th>
              <th className="pb-2 pr-2">Eixo</th>
              <th className="pb-2 pr-2">Testeira</th>
              <th className="pb-2 pr-2">Cód. motor</th>
              <th className="pb-2 pr-2">Cód. testeira</th>
              <th className="pb-2" />
            </tr>
          </thead>
          <tbody>
            {config.motores.map((m, i) => (
              <tr key={i}>
                <td className="pr-2 py-1 w-28">
                  <input type="number" value={m.capacidadeKg} onChange={(e) => updateMotor(i, { capacidadeKg: Number(e.target.value) || 0 })} className={inputCls} />
                </td>
                <td className="pr-2 py-1">
                  <select value={m.eixoId} onChange={(e) => updateMotor(i, { eixoId: e.target.value })} className={inputCls}>
                    {config.eixos.map((e) => (
                      <option key={e.id} value={e.id}>{e.nome}</option>
                    ))}
                  </select>
                </td>
                <td className="pr-2 py-1">
                  <input value={m.testeira} onChange={(e) => updateMotor(i, { testeira: e.target.value })} className={inputCls} />
                </td>
                <td className="pr-2 py-1 w-28">
                  <input value={m.codMotor || ""} onChange={(e) => updateMotor(i, { codMotor: e.target.value })} className={inputCls} />
                </td>
                <td className="pr-2 py-1 w-28">
                  <input value={m.codTesteira || ""} onChange={(e) => updateMotor(i, { codTesteira: e.target.value })} className={inputCls} />
                </td>
                <td className="py-1 w-8">
                  <button
                    type="button"
                    onClick={() => update({ motores: config.motores.filter((_, j) => j !== i) })}
                    className="text-red-500 hover:text-red-700"
                    title="Remover motor"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          type="button"
          onClick={() =>
            update({
              motores: [...config.motores, { capacidadeKg: 0, eixoId: config.eixos[0]?.id || "", testeira: "" }],
            })
          }
          className="mt-2 text-sm font-semibold text-primary-700 hover:underline"
        >
          + Adicionar motor
        </button>
      </section>

      {/* VÍNCULO COM MATÉRIA PRIMA */}
      <section className="rounded-xl border p-4 overflow-x-auto">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-bold text-gray-600 uppercase">Itens e preços (Matéria Prima)</h3>
            <p className="text-xs text-gray-500">
              Digite o custo aqui ou em Matéria Prima (cor "Padrão") — é o mesmo valor, salvo nos dois lugares.
            </p>
          </div>
          {naoVinculados > 0 && (
            <button
              type="button"
              onClick={handleSeed}
              disabled={seeding}
              className="px-3 py-2 text-xs font-semibold rounded-lg border border-primary-300 text-primary-700 bg-primary-50 hover:bg-primary-100 disabled:opacity-60 shrink-0"
            >
              {seeding ? "Cadastrando..." : `Cadastrar ${naoVinculados} item(ns) que faltam`}
            </button>
          )}
          {semCusto > 0 && (
            <button
              type="button"
              onClick={handleFillPrices}
              disabled={seeding}
              title="Grava a variação 'Padrão' com o preço bruto inicial do fornecedor nos itens vinculados que estão sem custo"
              className="px-3 py-2 text-xs font-semibold rounded-lg border border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100 disabled:opacity-60 shrink-0"
            >
              {seeding ? "Gravando..." : `Preencher preços iniciais (${semCusto} sem custo)`}
            </button>
          )}
        </div>
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="text-left text-xs text-gray-500 uppercase">
              <th className="pb-2 pr-2">Item</th>
              <th className="pb-2 pr-2 w-14">Un</th>
              <th className="pb-2 pr-2">Matéria-prima</th>
              <th className="pb-2 text-right w-32">Custo (R$)</th>
            </tr>
          </thead>
          <tbody>
            {catalogo.map((item) => {
              const mat = materialById.get(String(config.materiais[item.key] || ""));
              return (
                <tr key={item.key} className="border-t">
                  <td className="pr-2 py-1.5 text-gray-800">{item.nome}</td>
                  <td className="pr-2 py-1.5 text-gray-500">{item.unidade}</td>
                  <td className="pr-2 py-1.5">
                    <select
                      value={config.materiais[item.key] || ""}
                      onChange={(e) => {
                        const next = { ...config.materiais };
                        if (e.target.value) next[item.key] = e.target.value;
                        else delete next[item.key];
                        update({ materiais: next });
                      }}
                      className={`${inputCls} h-9`}
                    >
                      <option value="">— não vinculado —</option>
                      {materials.map((m) => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1.5 text-right">
                    {mat ? (
                      <>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          placeholder="a preencher"
                          value={costEdits[mat.id] ?? (mat.rawCost > 0 ? String(mat.rawCost) : "")}
                          onChange={(e) => {
                            const v = e.target.value;
                            setCostEdits((prev) => ({ ...prev, [mat.id]: v }));
                            setDirty(true);
                          }}
                          className={`w-28 h-9 px-2 border rounded-lg text-right text-sm font-semibold ${
                            (costEdits[mat.id] ?? String(mat.rawCost)) && num(costEdits[mat.id] ?? String(mat.rawCost)) > 0
                              ? "text-gray-900 border-gray-300"
                              : "text-amber-700 border-amber-300 bg-amber-50 placeholder-amber-500"
                          }`}
                        />
                        {mat.purchaseLengthMeters > 0 && (
                          <span className="block text-[10px] text-gray-400">
                            barra de {mat.purchaseLengthMeters} m = {money(mat.cost)}/m
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* INSUMOS EXTRAS — qualquer item da Matéria Prima (parafusos etc.) */}
        <div className="mt-5 border-t pt-4">
          <div className="flex items-start justify-between gap-3 mb-2">
            <div>
              <h4 className="text-sm font-bold text-gray-600 uppercase">Insumos extras da porta</h4>
              <p className="text-xs text-gray-500">
                Qualquer item da Matéria Prima (parafusos, buchas, solda…). Entra em toda porta orçada, sem desconto/IPI do
                fornecedor. O custo vem da Matéria Prima.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                update({
                  extras: [
                    ...(config.extras || []),
                    { id: Date.now().toString(36), materialId: "", nome: "", unidade: "UN", regra: "fixo", fator: 1 },
                  ],
                })
              }
              className="px-3 py-2 text-xs font-semibold rounded-lg bg-primary-600 text-white hover:bg-primary-700 shrink-0"
            >
              + Adicionar insumo
            </button>
          </div>

          {(config.extras || []).length === 0 ? (
            <p className="text-xs text-gray-400">Nenhum insumo extra. Clique em "+ Adicionar insumo".</p>
          ) : (
            <table className="w-full text-sm min-w-[720px]">
              <thead>
                <tr className="text-left text-xs text-gray-500 uppercase">
                  <th className="pb-2 pr-2">Matéria-prima</th>
                  <th className="pb-2 pr-2 w-52">Como calcular</th>
                  <th className="pb-2 pr-2 w-24">Qtd / fator</th>
                  <th className="pb-2 text-right w-24">Custo un.</th>
                  <th className="pb-2 text-right w-32">Total na porta</th>
                  <th className="pb-2 w-8" />
                </tr>
              </thead>
              <tbody>
                {(config.extras || []).map((x, i) => {
                  const mat = materialById.get(String(x.materialId));
                  const patchExtra = (p: Partial<typeof x>) =>
                    update({ extras: (config.extras || []).map((e, j) => (j === i ? { ...e, ...p } : e)) });
                  return (
                    <tr key={x.id} className="border-t">
                      <td className="pr-2 py-1.5">
                        <select
                          value={x.materialId}
                          onChange={(e) => {
                            const m = materialById.get(e.target.value);
                            const u = String(m?.unit || "").toLowerCase();
                            patchExtra({
                              materialId: e.target.value,
                              nome: m?.name || "",
                              unidade: u === "m²" || u === "m2" ? "M²" : u === "m" ? "MT" : "UN",
                            });
                          }}
                          className={`${inputCls} h-9`}
                        >
                          <option value="">— escolha da Matéria Prima —</option>
                          {materials.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.unit})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="pr-2 py-1.5">
                        <select
                          value={x.regra}
                          onChange={(e) => patchExtra({ regra: e.target.value as typeof x.regra })}
                          className={`${inputCls} h-9`}
                        >
                          {REGRAS_EXTRA.map((r) => (
                            <option key={r.id} value={r.id}>{r.label}</option>
                          ))}
                        </select>
                      </td>
                      <td className="pr-2 py-1.5">
                        {/* Texto (não "number") pra aceitar vírgula e número
                            quebrado: 0,5 / ,5 / 1,25. Guarda o que foi
                            digitado e grava o número já convertido. */}
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="ex.: 0,5"
                          value={fatorInputs[x.id] ?? (x.fator ? String(x.fator).replace(".", ",") : "")}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9.,]/g, "");
                            setFatorInputs((prev) => ({ ...prev, [x.id]: raw }));
                            const n = Number(raw.replace(",", "."));
                            patchExtra({ fator: Number.isFinite(n) && n > 0 ? n : 0 });
                          }}
                          onBlur={() =>
                            setFatorInputs((prev) => {
                              const next = { ...prev };
                              delete next[x.id];
                              return next;
                            })
                          }
                          className={`${inputCls} h-9`}
                        />
                      </td>
                      <td className={`py-1.5 text-right text-sm font-semibold ${mat && mat.cost > 0 ? "text-gray-900" : "text-amber-600"}`}>
                        {mat ? (mat.cost > 0 ? money(mat.cost) : "sem custo") : "—"}
                        {mat && (
                          <span className="block text-[10px] font-normal text-gray-400">por {mat.unit || "un"}</span>
                        )}
                      </td>
                      {/* Quantidade calculada × custo. Fixo = por porta; nas
                          outras regras usa a medida da simulação acima. */}
                      {(() => {
                        const linha = simulacao?.r.linhas.find((l) => l.slot === `extra:${x.id}`);
                        const qtd = linha ? linha.quantidade : x.regra === "fixo" ? Number(x.fator) || 0 : 0;
                        const total = mat && mat.cost > 0 ? qtd * mat.cost : 0;
                        return (
                          <td className="py-1.5 text-right text-sm font-bold text-gray-900">
                            {mat ? money(total) : "—"}
                            {mat && (
                              <span className="block text-[10px] font-normal text-gray-400">
                                {qtd.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} {mat.unit || "un"}
                                {x.regra !== "fixo" && simulacao ? ` (porta ${simAltura}×${simLargura})` : ""}
                              </span>
                            )}
                          </td>
                        );
                      })()}
                      <td className="py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => update({ extras: (config.extras || []).filter((_, j) => j !== i) })}
                          className="text-red-500 hover:text-red-700"
                          title="Remover insumo"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="text-[11px] text-gray-400 mt-2">
            Ex.: 24 parafusos por porta = "quantidade fixa por porta" e 24. Clique em Salvar no topo para gravar. Para mudar o
            preço de um insumo, edite em Matéria Prima.
          </p>
        </div>
      </section>
    </div>
  );
};

export default PortaEnrolarSettings;
