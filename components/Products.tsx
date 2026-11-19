import React, { useState, ChangeEvent, useMemo, useEffect } from 'react';
import {
  Product,
  ProductCompositionItem,
  InventoryItem,
  User,
  CalculationRule,
  VariableExpense,
  Quote
} from '../types';
import { Icon } from './icons/Icon';
import ProductModal from "./ProductModal";
import ProductReportModal from "./ProductReportModal";
import PortaEnrolarSettings from "./products/PortaEnrolarSettings";
import { PORTA_PRODUCT_NAME, loadPortaConfig } from "../services/portaEnrolarServices";
import { supabase } from "../services/supabase";
import {
  buildProductPayload,
  normalizeProductRow,
  saveProductWithFallback,
  showProductPersistenceWarning,
} from "../utils/productPersistence";

interface ProductsProps {
  products: Product[];
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
  quotes?: Quote[];
  rawMaterials: InventoryItem[];
  variableExpenses: VariableExpense[];
  currentUser: User;
}

const Products: React.FC<ProductsProps> = ({
  products,
  setProducts,
  quotes = [],
  rawMaterials,
  variableExpenses,
  currentUser
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  // "unique" = produtos únicos criados dentro de um orçamento (fora da grade fixa).
  // "porta" = regras da Porta de Enrolar Automática (parâmetros, motores,
  // vínculo com Matéria Prima) — só Admin.
  const [viewMode, setViewMode] = useState<'catalog' | 'unique' | 'porta'>('catalog');
  const isAdmin = currentUser?.role === 'Admin';

  // Produto "Porta de Enrolar Automática": não tem composição própria (a
  // composição é calculada pelas medidas), então o lápis abre a tela da Porta
  // de Enrolar em vez do cadastro vazio. Guarda qual deles está em uso.
  const [portaProdutoId, setPortaProdutoId] = useState<string | undefined>(undefined);
  useEffect(() => {
    loadPortaConfig().then((r) => setPortaProdutoId(r.config.produtoId)).catch(() => {});
  }, [viewMode]);
  const normName = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
  const isPortaProduct = (p: Product) =>
    String(p.id) === String(portaProdutoId || '') || normName(p.name || '') === normName(PORTA_PRODUCT_NAME);

  const handleOpenModal = (product: Product | null = null) => {
    setEditingProduct(product ? JSON.parse(JSON.stringify(product)) : null);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setEditingProduct(null);
    setIsModalOpen(false);
  };

  const handleSaveProduct = async (productData: Omit<Product, 'id'>) => {
    const payload = buildProductPayload(productData);

    if (editingProduct) {
      // Atualização otimista: fecha modal e atualiza estado imediatamente
      const optimisticProduct = {
        ...normalizeProductRow({ id: editingProduct.id, ...productData } as Record<string, unknown>),
        isUnique: editingProduct.isUnique,
      };
      setProducts((prev) =>
        prev.map((p) => (p.id === editingProduct.id ? optimisticProduct : p))
      );
      handleCloseModal();

      // Salva em segundo plano
      const updateResult = await saveProductWithFallback(
        "update",
        payload,
        editingProduct.id
      );

      if (!updateResult.ok) {
        alert(
          `Erro ao atualizar produto: ${(updateResult.error as any)?.message || "Erro desconhecido"}`
        );
        return;
      }

      showProductPersistenceWarning(updateResult.removedColumns || []);

      // Substitui pelo dado real do servidor se disponível
      if (updateResult.data) {
        const serverProduct = normalizeProductRow(
          updateResult.data as Record<string, unknown>
        );
        setProducts((prev) =>
          prev.map((p) => (p.id === editingProduct.id ? serverProduct : p))
        );
      }
    } else {
      // Novo produto: fecha modal imediatamente com ID temporário
      const tempId = `temp-${Date.now()}`;
      const optimisticProduct = normalizeProductRow({
        id: tempId,
        ...productData,
      } as Record<string, unknown>);
      setProducts((prev) => [optimisticProduct, ...prev]);
      handleCloseModal();

      // Salva em segundo plano
      const insertResult = await saveProductWithFallback("insert", payload);

      if (!insertResult.ok) {
        // Remove produto temporário em caso de erro
        setProducts((prev) => prev.filter((p) => p.id !== tempId));
        alert(
          `Erro ao salvar produto: ${(insertResult.error as any)?.message || "Erro desconhecido"}`
        );
        return;
      }

      showProductPersistenceWarning(insertResult.removedColumns || []);

      // Substitui ID temporário pelo ID real do servidor
      const newProduct = normalizeProductRow(
        ((insertResult.data as Record<string, unknown> | null) || { id: tempId, ...productData }) as Record<string, unknown>
      );
      setProducts((prev) =>
        prev.map((p) => (p.id === tempId ? newProduct : p))
      );
    }
  };

  const handleDuplicateProduct = async (product: Product) => {
    const payload: Record<string, unknown> = {
      name: `${product.name} (Cópia)`,
      category: product.category || "",
      productCategory: product.productCategory || "",
      productType: product.productType || "",
      productSubCategory1: product.productSubCategory1 || "",
      productSubCategory2: product.productSubCategory2 || "",
      composition: product.composition || [],
      image: product.image || "",
      desiredProfitMargin: Number(product.desiredProfitMargin || 0),
      minProfitValue: Number((product as any).minProfitValue || 0),
      fixedSalePrice: Number((product as any).fixedSalePrice || 0),
      laborCost: Number(product.laborCost || 0),
      productionHours: Number(product.productionHours || 0),
      assemblyHours: Number(product.assemblyHours || 0),
      hourlyRate: Number(product.hourlyRate || 0),
      professionalCount: Number((product as any).professionalCount || 0),
      professionalHours: Number((product as any).professionalHours || 0),
      professionalRate: Number((product as any).professionalRate || 0),
      helperCount: Number((product as any).helperCount || 0),
      helperHours: Number((product as any).helperHours || 0),
      helperRate: Number((product as any).helperRate || 0),
      instProfCount: Number((product as any).instProfCount || 0),
      instProfInstHours: Number((product as any).instProfInstHours || 0),
      instProfRate: Number((product as any).instProfRate || 0),
      instHelpCount: Number((product as any).instHelpCount || 0),
      instHelpInstHours: Number((product as any).instHelpInstHours || 0),
      instHelpRate: Number((product as any).instHelpRate || 0),
      laborSector: String((product as any).laborSector || ""),
      fixedCostRate: Number(product.fixedCostRate || 0),
      quantityReference: Number(product.quantityReference || 1),
      selectedCategoryColor: product.selectedCategoryColor || "",
      referenceWidthMm: Number(product.referenceWidthMm || 0),
      referenceHeightMm: Number(product.referenceHeightMm || 0),
      widthIncrement: Number((product as any).widthIncrement || 0),
      heightIncrement: Number((product as any).heightIncrement || 0),
    };

    const insertResult = await saveProductWithFallback("insert", payload);

    if (!insertResult.ok) {
      alert(
        `Erro ao duplicar produto: ${(insertResult.error as any)?.message || "Erro desconhecido"}`
      );
      return;
    }

    showProductPersistenceWarning(insertResult.removedColumns || []);

    // Garante um ID real do banco (bigint), mesmo que o insert não tenha
    // retornado a linha (ex.: RLS impedindo o select de retorno).
    let row = insertResult.data as Record<string, unknown> | null;
    if (!row || row.id === undefined || row.id === null) {
      const { data: latest } = await supabase
        .from("products")
        .select("*")
        .order("id", { ascending: false })
        .limit(1)
        .single();
      row = (latest as Record<string, unknown>) || null;
    }

    const newProduct = normalizeProductRow(row || { id: `temp-${Date.now()}`, ...payload });
    setProducts((prev) => [newProduct, ...prev]);
  };

  const handleDeleteProduct = async (id: string) => {
    if (window.confirm('Tem certeza que deseja excluir este produto?')) {
      const { data: deletedRows, error } = await supabase
        .from("products")
        .delete()
        .eq("id", id as any)
        .select("id");

      if (error) {
        alert(`Erro ao excluir produto: ${error.message}`);
        return;
      }

      if (!deletedRows || deletedRows.length === 0) {
        alert("Não foi possível excluir este produto no Supabase.");
        return;
      }

      setProducts((prev) => prev.filter((p) => p.id !== id));
    }
  };

  const catalogProducts = useMemo(() => products.filter((p) => !p.isUnique), [products]);
  const uniqueCount = products.length - catalogProducts.length;

  // Em qual orçamento cada produto único foi usado (OS + cliente).
  const uniqueUsage = useMemo(() => {
    const m = new Map<string, string[]>();
    quotes.forEach((q) => {
      (Array.isArray(q.items) ? q.items : []).forEach((it: any) => {
        const id = String(it?.productId ?? "");
        if (!id) return;
        const label = `OS ${q.quoteNumber ?? "—"} · ${q.customerName || "sem cliente"}`;
        const list = m.get(id) || [];
        if (!list.includes(label)) list.push(label);
        m.set(id, list);
      });
    });
    return m;
  }, [quotes]);

  const sortedProducts = useMemo(
    () =>
      products.filter((p) => (viewMode === 'unique' ? p.isUnique : !p.isUnique)).sort((a, b) =>
        (a.name || "").localeCompare(b.name || "", "pt-BR", { sensitivity: "base" })
      ),
    [products, viewMode]
  );

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    sortedProducts.forEach((product) => {
      if (product.category) set.add(product.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
  }, [sortedProducts]);

  const filteredProducts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return sortedProducts.filter((product) => {
      const matchesTerm =
        !term ||
        (product.name || "").toLowerCase().includes(term) ||
        (product.category || "").toLowerCase().includes(term);
      const matchesCategory = !categoryFilter || product.category === categoryFilter;
      return matchesTerm && matchesCategory;
    });
  }, [sortedProducts, searchTerm, categoryFilter]);

  if (viewMode === 'porta') {
    return (
      <div className="bg-white p-6 rounded-xl shadow-md">
        <button
          type="button"
          onClick={() => setViewMode('catalog')}
          className="mb-4 px-4 py-2 border border-gray-300 text-gray-700 font-semibold rounded-lg shadow-sm hover:bg-gray-50"
        >
          ← Catálogo
        </button>
        <PortaEnrolarSettings
          onProductCreated={(p) => setProducts((prev) => [...prev, p])}
          onProductUpdated={(p) => setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...p } : x)))}
        />
      </div>
    );
  }

  return (
    <div className="bg-white p-6 rounded-xl shadow-md">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-xl font-semibold text-gray-800">
          {viewMode === 'unique' ? 'Produtos Únicos' : 'Catálogo de Produtos'}
        </h3>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsReportOpen(true)}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 text-gray-700 font-semibold rounded-lg shadow-sm hover:bg-gray-50"
          >
            <Icon className="w-4 h-4">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
              <polyline points="10 9 9 9 8 9" />
            </Icon>
            Relatório
          </button>
          <button
            onClick={() => {
              setViewMode((m) => (m === 'unique' ? 'catalog' : 'unique'));
              setCategoryFilter('');
            }}
            title="Produtos criados dentro de um orçamento, fora da grade fixa"
            className={`flex items-center gap-2 px-4 py-2 border font-semibold rounded-lg shadow-sm ${
              viewMode === 'unique'
                ? 'bg-amber-50 border-amber-400 text-amber-800'
                : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
            }`}
          >
            {viewMode === 'unique' ? '← Catálogo' : `Produtos únicos (${uniqueCount})`}
          </button>
          {isAdmin && viewMode === 'catalog' && (
            <button
              onClick={() => setViewMode('porta')}
              title="Regras do cálculo automático da Porta de Enrolar (parâmetros, motores, preços)"
              className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 text-gray-700 font-semibold rounded-lg shadow-sm hover:bg-gray-50"
            >
              Porta de Enrolar
            </button>
          )}
          {viewMode === 'catalog' && <button
            onClick={() => handleOpenModal()}
            className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white font-semibold rounded-lg shadow-md hover:bg-primary-700"
          >
            <Icon className="w-5 h-5">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </Icon>
            Adicionar Produto
          </button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="relative max-w-sm flex-1 min-w-[220px]">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400">
            <Icon className="w-4 h-4">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </Icon>
          </span>
          <input
            type="text"
            value={searchTerm}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setSearchTerm(e.target.value)}
            placeholder="Buscar por nome ou categoria..."
            className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          <option value="">Todas as categorias</option>
          {categoryOptions.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        {categoryFilter && (
          <button
            type="button"
            onClick={() => setCategoryFilter('')}
            className="text-xs font-semibold text-primary-700 hover:underline"
          >
            Limpar filtro
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left text-gray-500">
          <thead className="text-xs text-gray-700 uppercase bg-gray-50">
            <tr>
              <th className="px-6 py-3">Foto</th>
              <th className="px-6 py-3">Nome do Produto</th>
              <th className="px-6 py-3">Categoria</th>
              <th className="px-6 py-3">{viewMode === 'unique' ? 'Orçamento' : 'Componentes'}</th>
              <th className="px-6 py-3 text-center">Ações</th>
            </tr>
          </thead>

          <tbody>
            {filteredProducts.map(product => (
              <tr
                key={product.id}
                className="bg-white border-b hover:bg-gray-50"
              >
                <td className="px-6 py-4">
                  <div className="h-10 w-10 rounded bg-white flex items-center justify-center overflow-hidden border border-gray-200 p-0.5">
                    {product.image ? (
                      <img
                        src={product.image}
                        alt={product.name}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <Icon className="text-gray-400 w-5 h-5">
                        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                      </Icon>
                    )}
                  </div>
                </td>

                <td className="px-6 py-4 font-medium text-gray-900">
                  {product.name}
                  {isPortaProduct(product) && (
                    String(product.id) === String(portaProdutoId || '') ? (
                      <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 border border-blue-200">
                        em uso na Porta de Enrolar
                      </span>
                    ) : (
                      <span
                        className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300"
                        title="Existe outro produto com este nome configurado na Porta de Enrolar — este não é usado"
                      >
                        duplicado — não usado, pode excluir
                      </span>
                    )
                  )}
                </td>

                <td className="px-6 py-4">
                  {product.category || (isPortaProduct(product) ? 'PORTA DE ENROLAR' : '')}
                </td>

                <td className="px-6 py-4">
                  {viewMode === 'unique'
                    ? (uniqueUsage.get(String(product.id)) || ['Não usado em orçamento salvo']).join(' | ')
                    : isPortaProduct(product)
                      ? <span className="text-xs text-gray-500">calculada pelas medidas</span>
                      : Array.isArray((product as any).composition) ? (product as any).composition.length : 0}
                </td>

                <td className="px-6 py-4 text-center space-x-2">
                  <button
                    onClick={() => (isPortaProduct(product) ? setViewMode('porta') : handleOpenModal(product))}
                    className="text-primary-600 hover:text-primary-800"
                    title={isPortaProduct(product) ? 'Abrir a configuração da Porta de Enrolar' : 'Editar'}
                  >
                    ✏️
                  </button>

                  {!isPortaProduct(product) && (
                  <button
                    onClick={() => handleDuplicateProduct(product)}
                    className="text-blue-500 hover:text-blue-700"
                    title={product.isUnique ? "Copiar para a grade de produtos fixos" : "Duplicar produto"}
                  >
                    📋
                  </button>
                  )}

                  <button
                    onClick={() => handleDeleteProduct(product.id)}
                    className="text-red-500 hover:text-red-700"
                  >
                    🗑
                  </button>
                </td>
              </tr>
            ))}

            {filteredProducts.length === 0 && viewMode === 'unique' && searchTerm.trim() === '' && categoryFilter === '' && (
              <tr>
                <td colSpan={5} className="px-6 py-6 text-center text-gray-400">
                  Nenhum produto único ainda. Crie pelo botão "Produto único" dentro do orçamento.
                </td>
              </tr>
            )}

            {filteredProducts.length === 0 && (searchTerm.trim() !== '' || categoryFilter !== '') && (
              <tr>
                <td colSpan={5} className="px-6 py-6 text-center text-gray-400">
                  Nenhum produto encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && (
        <ProductModal
          product={editingProduct}
          onClose={handleCloseModal}
          onSave={handleSaveProduct}
          rawMaterials={rawMaterials}
          variableExpenses={variableExpenses}
          currentUser={currentUser}
        />
      )}

      {isReportOpen && (
        <ProductReportModal
          products={catalogProducts}
          rawMaterials={rawMaterials}
          onClose={() => setIsReportOpen(false)}
        />
      )}
    </div>
  );
};
// build-2026-02-11

export default Products;
