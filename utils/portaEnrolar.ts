// Porta de Enrolar Automática — motor de cálculo.
//
// Função PURA (sem React, sem Supabase): recebe as medidas + a configuração
// (Produtos → Porta de Enrolar) e devolve a composição completa da porta
// (perfil, eixo, motor, guias...). Toda a regra vem da configuração — nada de
// número fixo no código além dos valores padrão abaixo.
//
// Contas de medida são feitas em MILÍMETROS INTEIROS e só convertidas para
// metro/m² no fim. Com ponto flutuante, 5,90 × 5,55 = 32,745 virava
// 32,74499… e arredondava errado para 32,74 (o certo é 32,75).

// ─────────────────────────────────────────────────────────────────────────
// Tipos
// ─────────────────────────────────────────────────────────────────────────

export type PortaUnidade = "M²" | "MT" | "UN";

/** Item de catálogo (o que pode entrar na composição). */
export interface PortaItemDef {
  key: string;
  nome: string;
  unidade: PortaUnidade;
  /** Itens do mesmo grupo podem ser trocados entre si no ajuste manual. */
  grupo?: string;
  /** Preço bruto inicial do fornecedor (usado ao cadastrar a matéria-prima). */
  precoInicial?: number;
}

export interface PortaEixo {
  id: string;
  nome: string;
  codigo?: string;
  precoInicial?: number;
}

export interface PortaMotor {
  capacidadeKg: number;
  eixoId: string;
  testeira: string;
  codMotor?: string;
  codTesteira?: string;
  precoMotorInicial?: number;
  precoTesteiraInicial?: number;
}

export interface PortaEnrolarConfig {
  roloPadraoMm: number;
  roloGrandeMm: number;
  /** A partir deste motor (kg) a porta usa o rolo grande (eixo ≥ 6"). */
  motorRoloGrandeKg: number;
  passoLaminaMm: number;
  fatorCargaKgM2: number;
  folgaGuiaMm: number;
  folgaTelescopicaMm: number;
  limiteAlturaMm: number;
  limiteLarguraMm: number;
  limiteChapa20Mm: number;
  qtdCantoneiras: number;
  descontoFornecedorPct: number;
  ipiPct: number;
  /** Peso estimado por m² de cortina, usado só pro frete do fornecedor. */
  pesoFreteKgM2: number;
  faixaAlturaMm: [number, number];
  faixaLarguraMm: [number, number];
  eixos: PortaEixo[];
  motores: PortaMotor[];
  /** Item da porta (key) → id da matéria-prima em Matéria Prima. */
  materiais: Record<string, string>;
  /** Produto do catálogo que dá margem / custo fixo / lucro mínimo. */
  produtoId?: string;
  /** Linha de Frete → Frete de Fornecedor usada no custo. */
  freteFornecedorId?: string;
  /** Instalação: porta com largura ACIMA deste limite usa as horas "grande". */
  instLimiteLarguraMm: number;
  /** Horas de instalação acima do limite (0 = mesmas horas da porta menor). */
  instHorasProfGrande: number;
  instHorasAjudGrande: number;
  /** Insumos extras (qualquer item da Matéria Prima), em toda porta. */
  extras: PortaInsumoExtra[];
}

export type PortaRegraExtra = "fixo" | "m2" | "largura" | "altura";
export const REGRAS_EXTRA: { id: PortaRegraExtra; label: string }[] = [
  { id: "fixo", label: "quantidade fixa por porta" },
  { id: "m2", label: "× m² da cortina" },
  { id: "largura", label: "× largura (m)" },
  { id: "altura", label: "× altura (m)" },
];

/** Insumo extra: material da Matéria Prima + como calcular a quantidade. */
export interface PortaInsumoExtra {
  id: string;
  materialId: string;
  nome: string;
  unidade: PortaUnidade;
  regra: PortaRegraExtra;
  /** Quantidade (fixo) ou multiplicador (m², largura, altura). */
  fator: number;
}

export const extraKey = (id: string) => `extra_${id}`;

export interface PortaOpcionais {
  pintura: boolean;
  alcapao: boolean;
  antiEsmagamento: boolean;
  /** Soleira com metalão abaixo do limite de largura (substitui a simples). */
  soleiraMetalao: boolean;
}

export const OPCIONAIS_PADRAO: PortaOpcionais = {
  pintura: true,
  alcapao: true,
  antiEsmagamento: false,
  soleiraMetalao: false,
};

export interface PortaEntrada {
  alturaMm: number;
  larguraMm: number;
  opcionais?: Partial<PortaOpcionais>;
}

/** Posição fixa da linha na composição (não muda quando o item é trocado). */
export type PortaSlot =
  | "perfil"
  | "eixo"
  | "motor"
  | "testeira"
  | "central"
  | "guia"
  | "recuo"
  | "soleira"
  | "pvc"
  | "trava"
  | "borracha"
  | "cantoneira"
  | "pintura"
  | "alcapao"
  | "antiEsmagamento"
  | `extra:${string}`;

export interface PortaLinha {
  slot: PortaSlot;
  key: string;
  nome: string;
  unidade: PortaUnidade;
  quantidade: number;
  grupo?: string;
  codigo?: string;
  /** Alterado à mão (trocado ou quantidade editada). */
  manual?: boolean;
  /** Quantidade/item que o cálculo automático daria. */
  automatico?: { key: string; quantidade: number };
  /** Insumo extra (não é do fornecedor da porta: sem desconto/IPI). */
  extra?: boolean;
}

export interface PortaResultado {
  alturaMm: number;
  larguraMm: number;
  roloMm: number;
  m2: number;
  cargaKg: number;
  motorKg: number;
  eixo: PortaEixo;
  testeira: string;
  portaGrande: boolean;
  cargaAcimaDoMaximo: boolean;
  avisos: string[];
  linhas: PortaLinha[];
}

export interface PortaAjuste {
  key?: string;
  quantidade?: number;
}
export type PortaAjustes = Partial<Record<PortaSlot, PortaAjuste>>;

// ─────────────────────────────────────────────────────────────────────────
// Valores padrão (editáveis em Produtos → Porta de Enrolar)
// ─────────────────────────────────────────────────────────────────────────

export const PORTA_ENROLAR_DEFAULTS: PortaEnrolarConfig = {
  roloPadraoMm: 600,
  roloGrandeMm: 700,
  motorRoloGrandeKg: 600,
  passoLaminaMm: 73,
  fatorCargaKgM2: 22,
  folgaGuiaMm: 100,
  folgaTelescopicaMm: 480,
  limiteAlturaMm: 4000,
  limiteLarguraMm: 6000,
  limiteChapa20Mm: 7500,
  qtdCantoneiras: 8,
  descontoFornecedorPct: 10,
  ipiPct: 10,
  pesoFreteKgM2: 22,
  instLimiteLarguraMm: 4000,
  instHorasProfGrande: 0,
  instHorasAjudGrande: 0,
  extras: [],
  faixaAlturaMm: [2000, 5000],
  faixaLarguraMm: [2000, 8500],
  eixos: [
    { id: "4_5", nome: 'Eixo de tubo redondo 4,5" (114,30 mm)', codigo: "000023", precoInicial: 72 },
    { id: "6", nome: 'Eixo de tubo redondo 6" (152,40 × 2,65 mm)', codigo: "000024", precoInicial: 99 },
    { id: "6_5", nome: 'Eixo de tubo redondo 6,5" (165,10 × 2,65 mm)', codigo: "000025", precoInicial: 135 },
    { id: "8_5", nome: 'Eixo de tubo redondo 8,5" (219,10 × 3,00 mm)', codigo: "000026" },
  ],
  motores: [
    { capacidadeKg: 200, eixoId: "4_5", testeira: "AC 200 – 32 cm – 1.1", codMotor: "000134", codTesteira: "000110", precoMotorInicial: 478.8, precoTesteiraInicial: 205.2 },
    { capacidadeKg: 400, eixoId: "4_5", testeira: "AC 400 – 36 cm – 1.2", codMotor: "000136", codTesteira: "000127", precoMotorInicial: 495, precoTesteiraInicial: 225 },
    { capacidadeKg: 600, eixoId: "6", testeira: "AC 500 – 42 cm – 1.3", codMotor: "000138", codTesteira: "000128", precoMotorInicial: 598.5, precoTesteiraInicial: 256.5 },
    { capacidadeKg: 700, eixoId: "6", testeira: "AC 700 – 42 cm – 1.4", codMotor: "000012", codTesteira: "000170", precoMotorInicial: 945, precoTesteiraInicial: 360 },
    { capacidadeKg: 800, eixoId: "6_5", testeira: "AC 800 – 45 cm – 1.5", codMotor: "000139", codTesteira: "000129", precoMotorInicial: 1305, precoTesteiraInicial: 405 },
    { capacidadeKg: 1000, eixoId: "8_5", testeira: "AC 1000 – 48 cm – 1.6", codMotor: "000140", codTesteira: "000169" },
  ],
  materiais: {},
};

/** Itens fixos do catálogo (os de motor/eixo/testeira vêm da tabela de motores). */
export const PORTA_ITENS_FIXOS: PortaItemDef[] = [
  { key: "perfil_f22", nome: "F22 – Perfil chapa 22 galvanizada fechada G-73", unidade: "M²", grupo: "perfil", precoInicial: 99 },
  { key: "perfil_f20", nome: "F20 – Perfil chapa 20 galvanizada fechada G-73", unidade: "M²", grupo: "perfil" },
  { key: "guia_70x30", nome: "Guia perfil U galvanizada 70×30×1,50 mm", unidade: "MT", grupo: "guia", precoInicial: 31.5 },
  { key: "guia_90x30", nome: "Guia perfil U galvanizada 90×30×1,50 mm", unidade: "MT", grupo: "guia", precoInicial: 36 },
  { key: "recuo_metalao", nome: "Metalão 40×40 para recuo das guias", unidade: "MT", grupo: "recuo", precoInicial: 18 },
  { key: "recuo_telescopica", nome: "Guia perfil telescópico 90×90 com recuo galvanizada", unidade: "MT", grupo: "recuo", precoInicial: 67.5 },
  { key: "soleira_simples", nome: "Soleira em perfil T chapa dupla G-73", unidade: "MT", grupo: "soleira", precoInicial: 29.7 },
  { key: "soleira_metalao", nome: "Soleira em T com metalão 60×40 embaixo", unidade: "MT", grupo: "soleira", precoInicial: 67.5 },
  { key: "central_comando", nome: "Central de comando com 3 controles 433,33 Hz", unidade: "UN", precoInicial: 135 },
  { key: "pvc_guias", nome: "PVC para as guias anti-ruído", unidade: "MT", precoInicial: 4.5 },
  { key: "trava_anti_ruido", nome: "Trava anti-ruído em polietileno – aço", unidade: "UN", precoInicial: 1.19 },
  { key: "borracha_soleira", nome: "Acabamento em borracha para vedação da soleira", unidade: "MT", precoInicial: 4.36 },
  { key: "cantoneira", nome: "Cantoneira de fixação para soldar nas guias", unidade: "UN", precoInicial: 4.5 },
  { key: "pintura", nome: "Pintura eletrostática cor sólida (de linha)", unidade: "M²", precoInicial: 45 },
  { key: "alcapao", nome: "Alçapão com parafusos e 1 fechadura 0,52 × 0,60", unidade: "UN", precoInicial: 326.7 },
  { key: "anti_esmagamento", nome: "Sistema de segurança anti-esmagamento (soleira)", unidade: "UN", precoInicial: 148.5 },
];

export const motorKey = (kg: number) => `motor_${kg}`;
export const testeiraKey = (kg: number) => `testeira_${kg}`;
export const eixoKey = (id: string) => `eixo_${id}`;

/** Catálogo completo (fixos + motores/testeiras/eixos da configuração). */
export const getPortaCatalogo = (config: PortaEnrolarConfig): PortaItemDef[] => [
  ...PORTA_ITENS_FIXOS.slice(0, 8),
  ...config.eixos.map((e) => ({ key: eixoKey(e.id), nome: e.nome, unidade: "MT" as const, grupo: "eixo", precoInicial: e.precoInicial })),
  ...config.motores.map((m) => ({
    key: motorKey(m.capacidadeKg),
    nome: `Automatizador ${m.capacidadeKg} kg`,
    unidade: "UN" as const,
    grupo: "motor",
    precoInicial: m.precoMotorInicial,
  })),
  ...config.motores.map((m) => ({
    key: testeiraKey(m.capacidadeKg),
    nome: `Chapa testeira ${m.testeira}`,
    unidade: "UN" as const,
    grupo: "testeira",
    precoInicial: m.precoTesteiraInicial,
  })),
  ...PORTA_ITENS_FIXOS.slice(8),
];

const codigoDoItem = (config: PortaEnrolarConfig, key: string): string | undefined => {
  for (const m of config.motores) {
    if (motorKey(m.capacidadeKg) === key) return m.codMotor;
    if (testeiraKey(m.capacidadeKg) === key) return m.codTesteira;
  }
  return config.eixos.find((e) => eixoKey(e.id) === key)?.codigo;
};

/** Mistura a configuração salva com os padrões (campos novos ganham o padrão). */
export const mergePortaConfig = (saved?: Partial<PortaEnrolarConfig> | null): PortaEnrolarConfig => ({
  ...PORTA_ENROLAR_DEFAULTS,
  ...(saved || {}),
  eixos: saved?.eixos?.length ? saved.eixos : PORTA_ENROLAR_DEFAULTS.eixos,
  motores: saved?.motores?.length ? saved.motores : PORTA_ENROLAR_DEFAULTS.motores,
  materiais: { ...(saved?.materiais || {}) },
  extras: Array.isArray(saved?.extras) ? saved!.extras : [],
});

// ─────────────────────────────────────────────────────────────────────────
// Arredondamento / conversão
// ─────────────────────────────────────────────────────────────────────────

/** mm → m com 2 casas (inteiro de cm, sem erro de ponto flutuante). */
const mmToM2casas = (mm: number) => Math.round(mm / 10) / 100;
/** mm² → m² com 2 casas. */
const mm2ToM2 = (mm2: number) => Math.round(mm2 / 10_000) / 100;
export const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

// ─────────────────────────────────────────────────────────────────────────
// Cálculo
// ─────────────────────────────────────────────────────────────────────────

export function calcularPortaEnrolar(entrada: PortaEntrada, config: PortaEnrolarConfig): PortaResultado {
  const H = Math.round(Number(entrada.alturaMm) || 0);
  const L = Math.round(Number(entrada.larguraMm) || 0);
  if (!(H > 0) || !(L > 0)) throw new Error("Altura e largura devem ser maiores que zero.");

  const op: PortaOpcionais = { ...OPCIONAIS_PADRAO, ...(entrada.opcionais || {}) };
  const motores = [...config.motores].sort((a, b) => a.capacidadeKg - b.capacidadeKg);
  if (motores.length === 0) throw new Error("Nenhum motor cadastrado na configuração.");
  const maior = motores[motores.length - 1];

  const escolherMotor = (carga: number) =>
    motores.find((m) => m.capacidadeKg >= carga - 1e-9) || maior;

  // PASSOS 1–3
  let roloMm = config.roloPadraoMm;
  let m2 = mm2ToM2(L * (H + roloMm));
  let carga = m2 * config.fatorCargaKgM2;
  let motor = escolherMotor(carga);

  // PASSO 4 — porta pesada ou larga usa o rolo grande; refaz 2 e 3.
  if (motor.capacidadeKg >= config.motorRoloGrandeKg || L >= config.limiteLarguraMm) {
    roloMm = config.roloGrandeMm;
    m2 = mm2ToM2(L * (H + roloMm));
    carga = m2 * config.fatorCargaKgM2;
    motor = escolherMotor(carga);
  }
  const cargaAcimaDoMaximo = carga > maior.capacidadeKg + 1e-9;

  // PASSO 5
  const eixo = config.eixos.find((e) => e.id === motor.eixoId) || { id: motor.eixoId, nome: `Eixo ${motor.eixoId}` };

  const alta = H > config.limiteAlturaMm;
  const larga = L >= config.limiteLarguraMm;
  const portaGrande = alta || larga;

  const avisos: string[] = [];
  if (cargaAcimaDoMaximo) {
    avisos.push(`Carga calculada acima de ${maior.capacidadeKg} kg — confirmar motor com o fornecedor`);
  }
  const [hMin, hMax] = config.faixaAlturaMm;
  const [lMin, lMax] = config.faixaLarguraMm;
  if (H < hMin || H > hMax) avisos.push(`Altura fora da faixa testada (${hMin} a ${hMax} mm) — conferir a composição.`);
  if (L < lMin || L > lMax) avisos.push(`Largura fora da faixa testada (${lMin} a ${lMax} mm) — conferir a composição.`);

  const catalogo = getPortaCatalogo(config);
  const def = (key: string) => catalogo.find((i) => i.key === key);
  const linha = (slot: PortaSlot, key: string, quantidade: number): PortaLinha => {
    const d = def(key);
    return {
      slot,
      key,
      nome: d?.nome || key,
      unidade: d?.unidade || "UN",
      quantidade,
      grupo: d?.grupo,
      codigo: codigoDoItem(config, key),
    };
  };

  const linhas: PortaLinha[] = [
    // Fórmula fixa + pelo motor
    linha("perfil", L < config.limiteChapa20Mm ? "perfil_f22" : "perfil_f20", m2),
    linha("eixo", eixoKey(eixo.id), mmToM2casas(L)),
    linha("motor", motorKey(motor.capacidadeKg), 1),
    linha("testeira", testeiraKey(motor.capacidadeKg), 1),
    linha("central", "central_comando", 1),
    // PASSO 6 — condicionais por medida (sempre um OU outro)
    linha("guia", !alta && !larga ? "guia_70x30" : "guia_90x30", mmToM2casas(2 * (H + config.folgaGuiaMm))),
    alta
      ? linha("recuo", "recuo_telescopica", mmToM2casas(2 * (H + config.folgaTelescopicaMm)))
      : linha("recuo", "recuo_metalao", mmToM2casas(2 * H)),
    linha("soleira", larga || op.soleiraMetalao ? "soleira_metalao" : "soleira_simples", mmToM2casas(L)),
    // PASSO 7 — fórmula fixa
    linha("pvc", "pvc_guias", mmToM2casas(4 * H)),
    linha("trava", "trava_anti_ruido", Math.round((H + roloMm) / config.passoLaminaMm)),
    linha("borracha", "borracha_soleira", mmToM2casas(L)),
    linha("cantoneira", "cantoneira", config.qtdCantoneiras),
  ];

  // PASSO 8 — opcionais
  if (op.pintura) linhas.push(linha("pintura", "pintura", m2));
  if (op.alcapao) linhas.push(linha("alcapao", "alcapao", 1));
  if (op.antiEsmagamento) linhas.push(linha("antiEsmagamento", "anti_esmagamento", 1));

  // Insumos extras (parafusos etc.), quantidade pela regra escolhida.
  (config.extras || []).forEach((x) => {
    const fator = Number(x.fator) || 0;
    if (!x.materialId || !(fator > 0)) return;
    const base =
      x.regra === "m2" ? m2 : x.regra === "largura" ? L / 1000 : x.regra === "altura" ? H / 1000 : 1;
    const qtd = x.regra === "fixo" ? fator : round2(base * fator);
    linhas.push({
      slot: `extra:${x.id}`,
      key: extraKey(x.id),
      nome: x.nome || "Insumo extra",
      unidade: x.unidade || "UN",
      quantidade: x.unidade === "UN" && x.regra !== "fixo" ? Math.ceil(qtd) : qtd,
      extra: true,
    });
  });

  return {
    alturaMm: H,
    larguraMm: L,
    roloMm,
    m2,
    cargaKg: round2(carga),
    motorKg: motor.capacidadeKg,
    eixo,
    testeira: motor.testeira,
    portaGrande,
    cargaAcimaDoMaximo,
    avisos,
    linhas,
  };
}

/** Itens que podem substituir a linha (mesmo grupo). */
export const opcoesDeTroca = (config: PortaEnrolarConfig, linha: PortaLinha): PortaItemDef[] =>
  linha.grupo ? getPortaCatalogo(config).filter((i) => i.grupo === linha.grupo) : [];

/** Aplica trocas/quantidades editadas pela vendedora. Linhas alteradas ficam `manual`. */
export function aplicarAjustes(
  linhas: PortaLinha[],
  ajustes: PortaAjustes | undefined,
  config: PortaEnrolarConfig
): PortaLinha[] {
  if (!ajustes) return linhas;
  const catalogo = getPortaCatalogo(config);
  return linhas.map((l) => {
    const a = ajustes[l.slot];
    if (!a) return l;
    const trocou = a.key && a.key !== l.key && catalogo.some((i) => i.key === a.key && i.grupo === l.grupo);
    const qtd = a.quantidade != null && Number.isFinite(a.quantidade) && a.quantidade >= 0 ? a.quantidade : undefined;
    const mudouQtd = qtd != null && qtd !== l.quantidade;
    if (!trocou && !mudouQtd) return l;
    const d = trocou ? catalogo.find((i) => i.key === a.key)! : undefined;
    return {
      ...l,
      key: d ? d.key : l.key,
      nome: d ? d.nome : l.nome,
      unidade: d ? d.unidade : l.unidade,
      codigo: d ? codigoDoItem(config, d.key) : l.codigo,
      quantidade: mudouQtd ? qtd! : l.quantidade,
      manual: true,
      automatico: { key: l.key, quantidade: l.quantidade },
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────
// Custo do fornecedor
// ─────────────────────────────────────────────────────────────────────────

export interface PortaLinhaCusto extends PortaLinha {
  unitario: number;
  total: number;
  semPreco: boolean;
}

export interface PortaCustoFornecedor {
  linhas: PortaLinhaCusto[];
  totalBruto: number;
  desconto: number;
  subtotal: number;
  impostos: number;
  custoFornecedor: number;
  /** Insumos extras (sem desconto/IPI do fornecedor). */
  custoInsumosExtras: number;
  /** Fornecedor + insumos extras = custo de material da porta. */
  custoMaterial: number;
  itensSemPreco: string[];
}

export function calcularCustoFornecedor(
  linhas: PortaLinha[],
  precos: Record<string, number | undefined>,
  config: Pick<PortaEnrolarConfig, "descontoFornecedorPct" | "ipiPct">
): PortaCustoFornecedor {
  const comCusto: PortaLinhaCusto[] = linhas.map((l) => {
    const unit = Number(precos[l.key]);
    const semPreco = !(unit > 0);
    const unitario = semPreco ? 0 : unit;
    return { ...l, unitario, total: round2(l.quantidade * unitario), semPreco };
  });
  const totalBruto = round2(comCusto.filter((l) => !l.extra).reduce((s, l) => s + l.total, 0));
  const custoInsumosExtras = round2(comCusto.filter((l) => l.extra).reduce((s, l) => s + l.total, 0));
  const desconto = round2((totalBruto * config.descontoFornecedorPct) / 100);
  const subtotal = round2(totalBruto - desconto);
  const impostos = round2((subtotal * config.ipiPct) / 100);
  return {
    linhas: comCusto,
    totalBruto,
    desconto,
    subtotal,
    impostos,
    custoFornecedor: round2(subtotal + impostos),
    custoInsumosExtras,
    custoMaterial: round2(subtotal + impostos + custoInsumosExtras),
    itensSemPreco: comCusto.filter((l) => l.semPreco).map((l) => l.nome),
  };
}

/** Peso estimado (kg) de UMA porta para o frete do fornecedor. */
export const pesoFreteKg = (m2: number, config: Pick<PortaEnrolarConfig, "pesoFreteKgM2">) =>
  round2(m2 * config.pesoFreteKgM2);

/**
 * Horas de instalação a usar pela largura: acima do limite, as horas
 * "grande" da configuração (se preenchidas); senão null = horas do produto.
 */
export const horasInstalacaoPorLargura = (
  larguraMm: number,
  config: Pick<PortaEnrolarConfig, "instLimiteLarguraMm" | "instHorasProfGrande" | "instHorasAjudGrande">
): { prof?: number; ajud?: number } | null => {
  if (!(larguraMm > config.instLimiteLarguraMm)) return null;
  const prof = config.instHorasProfGrande > 0 ? config.instHorasProfGrande : undefined;
  const ajud = config.instHorasAjudGrande > 0 ? config.instHorasAjudGrande : undefined;
  return prof === undefined && ajud === undefined ? null : { prof, ajud };
};

// ─────────────────────────────────────────────────────────────────────────
// Texto que o cliente vê
// ─────────────────────────────────────────────────────────────────────────

export const formatMedidaAxL = (alturaMm: number, larguraMm: number) =>
  `${Math.round(alturaMm)} × ${Math.round(larguraMm)} mm`;

export const nomeParaCliente = (alturaMm: number, larguraMm: number) =>
  `Porta de enrolar automática ${formatMedidaAxL(alturaMm, larguraMm)} (A × L)`;

export function descricaoParaCliente(linhas: PortaLinha[], motorKgFallback?: number): string {
  const tem = (key: string) => linhas.some((l) => l.key === key);
  const partes: string[] = [];
  if (tem("perfil_f20")) partes.push("chapa 20");
  else if (tem("perfil_f22")) partes.push("chapa 22");
  const motor = linhas.find((l) => l.slot === "motor");
  const kg = motor ? Number(motor.key.replace("motor_", "")) : motorKgFallback;
  if (kg) partes.push(`motor ${kg} kg`);
  if (tem("pintura")) partes.push("pintura eletrostática");
  if (tem("alcapao")) partes.push("com alçapão");
  if (tem("anti_esmagamento")) partes.push("com sistema anti-esmagamento");
  return partes.join(", ");
}
