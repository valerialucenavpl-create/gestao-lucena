import { Product, QuoteItem } from "../types";
import { montagemCategoriaOf, productIdForLookup } from "./montagemItem";

export type DeliverySector = "GRANITO" | "VIDROS" | "ALUMINIO" | "PORTAO AUTOMATICO" | "PRODUTOS PRONTOS";

export type QuoteRowAny = any;
export type ClientRowAny = any;

export const SECTOR_LABELS: Record<DeliverySector, string> = {
  GRANITO: "Granito",
  VIDROS: "Vidros",
  ALUMINIO: "Alumínio",
  "PORTAO AUTOMATICO": "Portas Automáticas de Enrolar",
  "PRODUTOS PRONTOS": "Produtos Prontos",
};

export const SECTOR_DOT_COLORS: Record<DeliverySector, string> = {
  GRANITO: "bg-amber-500",
  VIDROS: "bg-sky-500",
  ALUMINIO: "bg-slate-400",
  "PORTAO AUTOMATICO": "bg-purple-500",
  "PRODUTOS PRONTOS": "bg-emerald-500",
};

export type DeliveryEntry = {
  id: string;
  quoteId: string;
  sector: DeliverySector;
  saleDate: string;
  deliveryDate: string;
  clientName: string;
  clientAddress: string;
  clientPhone: string;
  productLabel: string;
  totalPrice: number;
  internalStatus: string;
  isPending: boolean;
};

export const normalizeText = (value: unknown) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();

export const parseIsoDate = (value: string) => {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
};

export const parseDateFlexible = (value: unknown) => {
  if (!value) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const raw = String(value).trim();
  if (!raw) return null;

  const iso = parseIsoDate(raw.slice(0, 10));
  if (iso) return iso;

  const brMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    const parsed = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
    if (Number.isNaN(parsed.getTime())) return null;
    if (
      parsed.getFullYear() !== Number(yyyy) ||
      parsed.getMonth() !== Number(mm) - 1 ||
      parsed.getDate() !== Number(dd)
    ) {
      return null;
    }
    return parsed;
  }

  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
};

export const formatDateToISO = (date: Date) => {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const formatDateShort = (value: string) => {
  const parsed = parseDateFlexible(value);
  return parsed ? parsed.toLocaleDateString("pt-BR") : "Data não informada";
};

export const adjustToBusinessDay = (date: Date) => {
  const adjusted = new Date(date);
  while (adjusted.getDay() === 0 || adjusted.getDay() === 6) {
    adjusted.setDate(adjusted.getDate() + 1);
  }
  return adjusted;
};

export const calculateDeliveryDate = (saleDate: string, leadDays: number) => {
  const parsedSale = parseDateFlexible(saleDate);
  if (!parsedSale) return "";

  const safeLeadDays = Math.max(0, Math.floor(Number(leadDays) || 0));
  parsedSale.setDate(parsedSale.getDate() + safeLeadDays);
  return formatDateToISO(adjustToBusinessDay(parsedSale));
};

export const parseQuoteItems = (items: unknown): QuoteItem[] => {
  if (Array.isArray(items)) return items as QuoteItem[];
  if (typeof items === "string") {
    try {
      const parsed = JSON.parse(items);
      return Array.isArray(parsed) ? (parsed as QuoteItem[]) : [];
    } catch {
      return [];
    }
  }
  return [];
};

export const extractDeliveryMetadata = (notes: unknown) => {
  const text = String(notes || "");
  const daysMatch = text.match(/Prazo de entrega:\s*(\d+)/i);
  const dateMatch = text.match(
    /Data prevista de entrega:\s*(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/i
  );

  let deliveryDate = "";
  if (dateMatch?.[1]) {
    const parsed = parseDateFlexible(dateMatch[1]);
    if (parsed) deliveryDate = formatDateToISO(parsed);
  }

  return {
    deliveryLeadDays: daysMatch?.[1] ? Number(daysMatch[1]) : undefined,
    deliveryDate,
  };
};

export const getClientAddressLabel = (client: ClientRowAny) => {
  const address = client?.address;

  if (typeof address === "string" && address.trim()) return address.trim();

  if (address && typeof address === "object") {
    const parts = [
      address.street,
      address.number,
      address.neighborhood,
      address.city,
      address.state,
    ]
      .map((part: unknown) => String(part || "").trim())
      .filter(Boolean);

    if (parts.length > 0) return parts.join(", ");
  }

  const fallback = String(client?.address || "").trim();
  return fallback || "Endereço não informado";
};

export const inferSectorFromItem = (item: QuoteItem, productsMap: Record<string, Product>): DeliverySector => {
  // Montagem avulsa: productId é id de montagem, não de produto (coincidia
  // com um produto qualquer). Usa a categoria da montagem salva no item.
  const mc = montagemCategoriaOf(item);
  if (mc === "Vidro") return "VIDROS";
  if (mc === "Aluminio") return "ALUMINIO";
  if (mc === "Portao") return "PORTAO AUTOMATICO";
  if (mc === "ProdutosProntos") return "PRODUTOS PRONTOS";
  if (mc === "Marmore") return "GRANITO";
  const pid = productIdForLookup(item);
  const product = (pid ? productsMap[pid] : undefined) as Product | undefined;

  // 1. Prioridade: categoria cadastrada no produto (mais confiável).
  // O produto é salvo com "productCategory" (ex.: ALUMINIO, ACESSORIO DE
  // MOTOR) — "category" quase nunca vem preenchido do banco, então usar só
  // ele fazia essa checagem nunca bater e todo item cair no fallback por
  // nome abaixo, classificando portões de alumínio como "Portão Automático"
  // só porque o nome do produto contém a palavra "Portão".
  const category = normalizeText(
    (product as any)?.productCategory || product?.category || ""
  );

  // Produtos prontos: itens sem medida do catálogo (controles, fechaduras,
  // cremalheiras etc.) — setor próprio, não entram na equipe de alumínio.
  if (category === "ACESSORIO DE MOTOR" || category.includes("PRODUTO PRONTO")) {
    return "PRODUTOS PRONTOS";
  }
  // Alumínio: portas, portões, grades e acessórios de alumínio, além de
  // motores residenciais (que ficam na mesma equipe/entrega de alumínio).
  if (category.includes("ALUMINIO") || category === "MOTOR RESIDENCIAL") {
    return "ALUMINIO";
  }
  // Setor de portas automáticas: reconhece o nome antigo das categorias
  // ("... PORTAO AUTOMATICO"), o novo ("... PORTAS AUTOMATICAS DE ENROLAR") e a
  // Porta de Enrolar (categoria "PORTA DE ENROLAR").
  if (category.includes("PORTAO") || category.includes("ENROLAR")) return "PORTAO AUTOMATICO";
  if (category.includes("VIDRO")) return "VIDROS";
  if (category.includes("GRANITO") || category.includes("PEDRA") || category.includes("MARMORE")) return "GRANITO";

  // 2. Fallback: infere pelo nome/descrição (sem considerar categoria)
  const nameText = normalizeText(
    `${product?.name || ""} ${item.productName || ""} ${item.description || ""}`
  );
  if (nameText.includes("PORTAO") || nameText.includes("ENROLAR")) return "PORTAO AUTOMATICO";
  if (nameText.includes("VIDRO")) return "VIDROS";
  if (nameText.includes("ALUMINIO")) return "ALUMINIO";
  return "GRANITO";
};

export const buildDeliveryEntriesBySector = (
  quotes: QuoteRowAny[],
  clients: ClientRowAny[],
  productsCatalog: Product[]
): Record<DeliverySector, DeliveryEntry[]> => {
  const productsMap = (Array.isArray(productsCatalog) ? productsCatalog : []).reduce(
    (acc, product) => {
      acc[String(product.id)] = product;
      return acc;
    },
    {} as Record<string, Product>
  );

  const clientsMap = (Array.isArray(clients) ? clients : []).reduce((acc, client) => {
    acc[String(client.id)] = client;
    return acc;
  }, {} as Record<string, ClientRowAny>);

  const buckets: Record<DeliverySector, DeliveryEntry[]> = {
    GRANITO: [],
    VIDROS: [],
    ALUMINIO: [],
    "PORTAO AUTOMATICO": [],
    "PRODUTOS PRONTOS": [],
  };

  (Array.isArray(quotes) ? quotes : []).filter((q: any) => q.status === "Aprovado").forEach((quote) => {
    const quoteItems = parseQuoteItems(quote?.items);
    if (quoteItems.length === 0) return;

    const saleDateISO = formatDateToISO(parseDateFlexible(quote?.date) || new Date());
    const metadata = extractDeliveryMetadata(quote?.measurementNotes ?? quote?.measurement_notes);
    const deliveryDateISO =
      metadata.deliveryDate ||
      calculateDeliveryDate(saleDateISO, Number(metadata.deliveryLeadDays ?? 20));

    // Quem chama essa função às vezes passa a linha crua do Supabase
    // (snake_case) em vez do Quote normalizado (camelCase) — sem os
    // fallbacks abaixo, customerName/internalStatus/clientId vinham sempre
    // undefined, fazendo todo pedido cair em "Cliente não informado" e
    // nunca sair da lista de pendentes mesmo já marcado como Entregue.
    const quoteClient = clientsMap[String(quote?.clientId ?? quote?.client_id)];
    const clientAddress = getClientAddressLabel(quoteClient);
    const clientPhone = String(quoteClient?.phone || "").trim();
    const internalStatus = String(quote?.internalStatus ?? quote?.internal_status ?? "Pedido");
    // "Concluindo" (marcação manual, ver Sales.tsx getComputedStatus) tira a
    // venda do setor de entregas — já foi finalizada, não é mais pendente
    // de produção/entrega pra equipe nenhuma.
    const saleCompleted = Boolean(quote?.saleCompleted ?? quote?.sale_completed);
    // Com data de entrega preenchida (etiqueta "Entregue – a receber" em
    // Vendas) já saiu da loja, mesmo que o status interno não tenha mudado.
    const delivered = Boolean(quote?.deliveredAt ?? quote?.delivered_at);
    const isPending = internalStatus !== "Entregue" && !saleCompleted && !delivered;
    const totalPrice = Number(quote?.totalPrice || quote?.total_price || 0);

    const itemsBySector = new Map<DeliverySector, Set<string>>();

    quoteItems.forEach((item) => {
      const sector = inferSectorFromItem(item, productsMap);
      const pid = productIdForLookup(item);
      const product = (pid ? productsMap[pid] : undefined) as Product | undefined;
      const label = String(product?.name || item.productName || item.description || "").trim();

      if (!itemsBySector.has(sector)) itemsBySector.set(sector, new Set());
      if (label) itemsBySector.get(sector)!.add(label);
    });

    itemsBySector.forEach((labels, sector) => {
      buckets[sector].push({
        id: `${quote?.id || Date.now()}-${sector}`,
        quoteId: String(quote?.id ?? ""),
        sector,
        saleDate: saleDateISO,
        deliveryDate: deliveryDateISO,
        clientName: String(quote?.customerName || quote?.customer_name || "Cliente não informado"),
        clientAddress,
        clientPhone,
        productLabel: Array.from(labels).join(", "),
        totalPrice,
        internalStatus,
        isPending,
      });
    });
  });

  (Object.keys(buckets) as DeliverySector[]).forEach((sector) => {
    buckets[sector] = buckets[sector].sort((a, b) => {
      const aDate = parseDateFlexible(a.deliveryDate)?.getTime() || 0;
      const bDate = parseDateFlexible(b.deliveryDate)?.getTime() || 0;
      return aDate - bDate;
    });
  });

  return buckets;
};
