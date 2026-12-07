// Montagem avulsa no orçamento (item "qi-montagem-…") guarda em productId o
// id da MONTAGEM, não de um produto. Como montagens e produtos têm numeração
// própria no banco, esse id pode coincidir com o de um produto qualquer — e
// aí o item era classificado pela categoria desse produto (ex.: montagem de
// jazigo caindo em "Vidro"). Toda classificação por setor/categoria deve
// passar por aqui antes de procurar o productId em produtos.
import type { MontagemCategoria } from "../types";

export const isMontagemItem = (item: any) => String(item?.id ?? "").startsWith("qi-montagem-");

// Produto do catálogo do item — nunca para montagem avulsa.
export const productIdForLookup = (item: any) => (isMontagemItem(item) ? "" : String(item?.productId ?? ""));

// Categoria da montagem: a salva no item (itens novos) ou, nos antigos, a
// do cadastro de Montagens (quando a lista estiver disponível).
export const montagemCategoriaOf = (
  item: any,
  montagens?: { id: string; categoria?: MontagemCategoria }[]
): MontagemCategoria | undefined => {
  if (!isMontagemItem(item)) return undefined;
  return item?.montagemCategoria || montagens?.find((m) => String(m.id) === String(item?.productId))?.categoria;
};

// Chave do detalhamento financeiro (Admin) por categoria. Montagem sem
// categoria cadastrada fica em Mármore (é de onde vêm as montagens avulsas).
export const montagemCategoryKey = (
  categoria?: MontagemCategoria
): "MARMORE" | "VIDRO" | "ALUMINIO" | "ACESSORIOS" => {
  if (categoria === "Vidro") return "VIDRO";
  if (categoria === "Aluminio" || categoria === "Portao") return "ALUMINIO";
  if (categoria === "ProdutosProntos") return "ACESSORIOS";
  return "MARMORE";
};
