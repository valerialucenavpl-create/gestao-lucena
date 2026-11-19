import { describe, expect, it } from "vitest";
import {
  PORTA_ENROLAR_DEFAULTS as CFG,
  aplicarAjustes,
  calcularCustoFornecedor,
  calcularPortaEnrolar,
  descricaoParaCliente,
  getPortaCatalogo,
  nomeParaCliente,
} from "./portaEnrolar";

// Casos tirados dos orçamentos do fornecedor (seção 10 do prompt), já com as
// NOSSAS regras (rolo 0,70 a partir do eixo de 6" e fator de carga 22).
type Caso = {
  n: number;
  h: number;
  l: number;
  rolo: number;
  m2: number;
  motor: number;
  eixo: string;
  chapa: "perfil_f22" | "perfil_f20";
  guia: "guia_70x30" | "guia_90x30";
  guiaM: number;
  recuo: "recuo_metalao" | "recuo_telescopica";
  recuoM: number;
  soleira: "soleira_simples" | "soleira_metalao";
  pvc: number;
  travas: number;
  grande: boolean;
};

const CASOS: Caso[] = [
  { n: 1, h: 2200, l: 2120, rolo: 600, m2: 5.94, motor: 200, eixo: "eixo_4_5", chapa: "perfil_f22", guia: "guia_70x30", guiaM: 4.6, recuo: "recuo_metalao", recuoM: 4.4, soleira: "soleira_simples", pvc: 8.8, travas: 38, grande: false },
  { n: 2, h: 2500, l: 3000, rolo: 600, m2: 9.3, motor: 400, eixo: "eixo_4_5", chapa: "perfil_f22", guia: "guia_70x30", guiaM: 5.2, recuo: "recuo_metalao", recuoM: 5.0, soleira: "soleira_simples", pvc: 10.0, travas: 42, grande: false },
  { n: 3, h: 2900, l: 3300, rolo: 600, m2: 11.55, motor: 400, eixo: "eixo_4_5", chapa: "perfil_f22", guia: "guia_70x30", guiaM: 6.0, recuo: "recuo_metalao", recuoM: 5.8, soleira: "soleira_simples", pvc: 11.6, travas: 48, grande: false },
  { n: 4, h: 3050, l: 4560, rolo: 600, m2: 16.64, motor: 400, eixo: "eixo_4_5", chapa: "perfil_f22", guia: "guia_70x30", guiaM: 6.3, recuo: "recuo_metalao", recuoM: 6.1, soleira: "soleira_simples", pvc: 12.2, travas: 50, grande: false },
  { n: 5, h: 3150, l: 4590, rolo: 600, m2: 17.21, motor: 400, eixo: "eixo_4_5", chapa: "perfil_f22", guia: "guia_70x30", guiaM: 6.5, recuo: "recuo_metalao", recuoM: 6.3, soleira: "soleira_simples", pvc: 12.6, travas: 51, grande: false },
  { n: 6, h: 3500, l: 5330, rolo: 700, m2: 22.39, motor: 600, eixo: "eixo_6", chapa: "perfil_f22", guia: "guia_70x30", guiaM: 7.2, recuo: "recuo_metalao", recuoM: 7.0, soleira: "soleira_simples", pvc: 14.0, travas: 58, grande: false },
  { n: 7, h: 4000, l: 4790, rolo: 700, m2: 22.51, motor: 600, eixo: "eixo_6", chapa: "perfil_f22", guia: "guia_70x30", guiaM: 8.2, recuo: "recuo_metalao", recuoM: 8.0, soleira: "soleira_simples", pvc: 16.0, travas: 64, grande: false },
  { n: 8, h: 4000, l: 6500, rolo: 700, m2: 30.55, motor: 700, eixo: "eixo_6", chapa: "perfil_f22", guia: "guia_90x30", guiaM: 8.2, recuo: "recuo_metalao", recuoM: 8.0, soleira: "soleira_metalao", pvc: 16.0, travas: 64, grande: true },
  { n: 9, h: 4850, l: 5900, rolo: 700, m2: 32.75, motor: 800, eixo: "eixo_6_5", chapa: "perfil_f22", guia: "guia_90x30", guiaM: 9.9, recuo: "recuo_telescopica", recuoM: 10.66, soleira: "soleira_simples", pvc: 19.4, travas: 76, grande: true },
  { n: 10, h: 4900, l: 8440, rolo: 700, m2: 47.26, motor: 1000, eixo: "eixo_8_5", chapa: "perfil_f20", guia: "guia_90x30", guiaM: 10.0, recuo: "recuo_telescopica", recuoM: 10.76, soleira: "soleira_metalao", pvc: 19.6, travas: 77, grande: true },
];

const porSlot = (r: ReturnType<typeof calcularPortaEnrolar>, slot: string) => {
  const l = r.linhas.find((x) => x.slot === slot);
  if (!l) throw new Error(`linha ${slot} ausente`);
  return l;
};

describe("Porta de enrolar — 10 casos de referência", () => {
  for (const c of CASOS) {
    it(`caso ${c.n}: ${c.h} × ${c.l} mm`, () => {
      const r = calcularPortaEnrolar({ alturaMm: c.h, larguraMm: c.l }, CFG);

      expect(r.roloMm).toBe(c.rolo);
      expect(r.m2).toBe(c.m2);
      expect(r.motorKg).toBe(c.motor);
      expect(porSlot(r, "eixo").key).toBe(c.eixo);
      expect(porSlot(r, "eixo").quantidade).toBe(c.l / 1000);
      expect(porSlot(r, "perfil").key).toBe(c.chapa);
      expect(porSlot(r, "perfil").quantidade).toBe(c.m2);
      expect(porSlot(r, "guia").key).toBe(c.guia);
      expect(porSlot(r, "guia").quantidade).toBe(c.guiaM);
      expect(porSlot(r, "recuo").key).toBe(c.recuo);
      expect(porSlot(r, "recuo").quantidade).toBe(c.recuoM);
      expect(porSlot(r, "soleira").key).toBe(c.soleira);
      expect(porSlot(r, "pvc").quantidade).toBe(c.pvc);
      expect(porSlot(r, "trava").quantidade).toBe(c.travas);
      expect(porSlot(r, "motor").key).toBe(`motor_${c.motor}`);
      expect(porSlot(r, "testeira").key).toBe(`testeira_${c.motor}`);
      expect(porSlot(r, "cantoneira").quantidade).toBe(8);
      expect(porSlot(r, "borracha").quantidade).toBe(c.l / 1000);
      expect(r.portaGrande).toBe(c.grande);
      expect(r.cargaAcimaDoMaximo).toBe(c.n === 10);
    });
  }

  it("caso 10 mostra o alerta de carga acima de 1000 kg", () => {
    const r = calcularPortaEnrolar({ alturaMm: 4900, larguraMm: 8440 }, CFG);
    expect(r.cargaKg).toBeCloseTo(1039.72, 2);
    expect(r.avisos.some((a) => a.includes("acima de 1000 kg"))).toBe(true);
  });

  it("motor de 600 usa a testeira AC 500", () => {
    const r = calcularPortaEnrolar({ alturaMm: 3500, larguraMm: 5330 }, CFG);
    expect(r.testeira).toContain("AC 500");
  });
});

describe("Porta de enrolar — opcionais", () => {
  it("pintura e alçapão vêm marcados por padrão; anti-esmagamento não", () => {
    const r = calcularPortaEnrolar({ alturaMm: 3150, larguraMm: 4590 }, CFG);
    expect(porSlot(r, "pintura").quantidade).toBe(17.21);
    expect(porSlot(r, "alcapao").quantidade).toBe(1);
    expect(r.linhas.some((l) => l.slot === "antiEsmagamento")).toBe(false);
  });

  it("desmarcar opcionais remove as linhas; soleira com metalão substitui a simples", () => {
    const r = calcularPortaEnrolar(
      { alturaMm: 3150, larguraMm: 4590, opcionais: { pintura: false, alcapao: false, antiEsmagamento: true, soleiraMetalao: true } },
      CFG
    );
    expect(r.linhas.some((l) => l.slot === "pintura")).toBe(false);
    expect(r.linhas.some((l) => l.slot === "alcapao")).toBe(false);
    expect(porSlot(r, "antiEsmagamento").quantidade).toBe(1);
    expect(porSlot(r, "soleira").key).toBe("soleira_metalao");
    expect(r.linhas.filter((l) => l.slot === "soleira")).toHaveLength(1);
  });
});

describe("Porta de enrolar — validação e avisos", () => {
  it("recusa medida zero ou negativa", () => {
    expect(() => calcularPortaEnrolar({ alturaMm: 0, larguraMm: 3000 }, CFG)).toThrow();
    expect(() => calcularPortaEnrolar({ alturaMm: 3000, larguraMm: -5 }, CFG)).toThrow();
  });

  it("avisa (sem bloquear) quando sai da faixa testada", () => {
    const r = calcularPortaEnrolar({ alturaMm: 1800, larguraMm: 9000 }, CFG);
    expect(r.avisos.some((a) => a.startsWith("Altura fora"))).toBe(true);
    expect(r.avisos.some((a) => a.startsWith("Largura fora"))).toBe(true);
    expect(r.linhas.length).toBeGreaterThan(0);
  });

  it("parâmetros vêm da configuração (ex.: fator de carga)", () => {
    const r = calcularPortaEnrolar({ alturaMm: 2200, larguraMm: 2120 }, { ...CFG, fatorCargaKgM2: 40 });
    expect(r.motorKg).toBe(400); // 5,94 × 40 = 237,6 kg
  });
});

describe("Porta de enrolar — ajuste manual", () => {
  const base = calcularPortaEnrolar({ alturaMm: 3150, larguraMm: 4590 }, CFG);

  it("troca item pelo par e edita quantidade, marcando como manual", () => {
    const linhas = aplicarAjustes(base.linhas, { guia: { key: "guia_90x30" }, trava: { quantidade: 55 } }, CFG);
    const guia = linhas.find((l) => l.slot === "guia")!;
    const trava = linhas.find((l) => l.slot === "trava")!;
    expect(guia.key).toBe("guia_90x30");
    expect(guia.quantidade).toBe(6.5);
    expect(guia.manual).toBe(true);
    expect(guia.automatico).toEqual({ key: "guia_70x30", quantidade: 6.5 });
    expect(trava.quantidade).toBe(55);
    expect(trava.manual).toBe(true);
    expect(linhas.find((l) => l.slot === "perfil")!.manual).toBeUndefined();
  });

  it("não aceita trocar por item de outro grupo", () => {
    const linhas = aplicarAjustes(base.linhas, { guia: { key: "perfil_f20" } }, CFG);
    expect(linhas.find((l) => l.slot === "guia")!.key).toBe("guia_70x30");
  });

  it("sem ajustes = cálculo automático (restaurar)", () => {
    expect(aplicarAjustes(base.linhas, {}, CFG)).toEqual(base.linhas);
    expect(aplicarAjustes(base.linhas, undefined, CFG)).toEqual(base.linhas);
  });
});

describe("Porta de enrolar — custo do fornecedor", () => {
  const precosIniciais = Object.fromEntries(
    getPortaCatalogo(CFG).map((i) => [i.key, i.precoInicial])
  ) as Record<string, number | undefined>;

  it("caso 5: bruto − 10% desconto + 10% IPI", () => {
    const r = calcularPortaEnrolar({ alturaMm: 3150, larguraMm: 4590 }, CFG);
    const c = calcularCustoFornecedor(r.linhas, precosIniciais, CFG);
    // 17,21×99 + 4,59×72 + 495 + 225 + 135 + 6,5×31,5 + 6,3×18 + 4,59×29,7
    // + 12,6×4,5 + 51×1,19 + 4,59×4,36 + 8×4,5 + 17,21×45 + 326,7
    const esperado =
      1703.79 + 330.48 + 495 + 225 + 135 + 204.75 + 113.4 + 136.32 + 56.7 + 60.69 + 20.01 + 36 + 774.45 + 326.7;
    expect(c.totalBruto).toBeCloseTo(esperado, 2);
    expect(c.desconto).toBeCloseTo(esperado * 0.1, 2);
    expect(c.custoFornecedor).toBeCloseTo(esperado * 0.9 * 1.1, 1);
    expect(c.itensSemPreco).toEqual([]);
  });

  it("lista itens sem preço (ex.: F20, motor 1000)", () => {
    const r = calcularPortaEnrolar({ alturaMm: 4900, larguraMm: 8440 }, CFG);
    const c = calcularCustoFornecedor(r.linhas, precosIniciais, CFG);
    expect(c.itensSemPreco.length).toBe(4); // F20, eixo 8,5", motor 1000, testeira 1000
  });
});

describe("Porta de enrolar — texto para o cliente", () => {
  it("monta nome e descrição numa linha só", () => {
    const r = calcularPortaEnrolar({ alturaMm: 3150, larguraMm: 4590 }, CFG);
    expect(nomeParaCliente(3150, 4590)).toBe("Porta de enrolar automática 3150 × 4590 mm (A × L)");
    expect(descricaoParaCliente(r.linhas)).toBe("chapa 22, motor 400 kg, pintura eletrostática, com alçapão");
  });
});

import { horasInstalacaoPorLargura } from "./portaEnrolar";

describe("Porta de enrolar — horas de instalação pela largura", () => {
  const cfg = { ...CFG, instLimiteLarguraMm: 4000, instHorasProfGrande: 6, instHorasAjudGrande: 0 };
  it("até 4000 mm usa as horas do produto", () => {
    expect(horasInstalacaoPorLargura(4000, cfg)).toBeNull();
    expect(horasInstalacaoPorLargura(3500, cfg)).toBeNull();
  });
  it("acima de 4000 mm usa as horas da faixa maior (campo 0 = mantém o do produto)", () => {
    expect(horasInstalacaoPorLargura(4001, cfg)).toEqual({ prof: 6, ajud: undefined });
  });
  it("sem horas da faixa maior preenchidas, não muda nada", () => {
    expect(horasInstalacaoPorLargura(6000, { ...cfg, instHorasProfGrande: 0 })).toBeNull();
  });
});

describe("Porta de enrolar — insumos extras", () => {
  const cfgExtras = {
    ...CFG,
    extras: [
      { id: "p", materialId: "10", nome: "Parafuso", unidade: "UN" as const, regra: "fixo" as const, fator: 24 },
      { id: "s", materialId: "11", nome: "Solda", unidade: "MT" as const, regra: "largura" as const, fator: 2 },
      { id: "b", materialId: "12", nome: "Bucha", unidade: "UN" as const, regra: "m2" as const, fator: 1.5 },
      { id: "x", materialId: "", nome: "sem material", unidade: "UN" as const, regra: "fixo" as const, fator: 3 },
    ],
  };
  const r = calcularPortaEnrolar({ alturaMm: 3150, larguraMm: 4590 }, cfgExtras);
  const extra = (id: string) => r.linhas.find((l) => l.slot === `extra:${id}`);

  it("calcula a quantidade pela regra escolhida", () => {
    expect(extra("p")!.quantidade).toBe(24);
    expect(extra("s")!.quantidade).toBe(9.18); // 4,59 m × 2
    expect(extra("b")!.quantidade).toBe(26); // 17,21 × 1,5 = 25,8 → arredonda pra cima (UN)
    expect(extra("x")).toBeUndefined(); // sem matéria-prima escolhida: ignora
  });

  it("insumo extra fica fora do desconto e do IPI do fornecedor", () => {
    const precos = { perfil_f22: 100, extra_p: 0.5 } as Record<string, number>;
    const c = calcularCustoFornecedor(r.linhas, precos, CFG);
    expect(c.custoInsumosExtras).toBe(12); // 24 × 0,50
    expect(c.totalBruto).toBeCloseTo(1721, 2); // só F22 (17,21 × 100)
    expect(c.custoMaterial).toBeCloseTo(c.custoFornecedor + 12, 2);
  });
});
