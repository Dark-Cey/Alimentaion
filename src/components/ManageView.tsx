import {ArrowUpRight, Plus, Trash2, X} from 'lucide-react';
import {useState} from 'react';
import type {Store} from '../types/alimentation';
import {ConfirmModal} from './ConfirmModal';

interface ManageViewProps {
  stores: Store[];
  activeStore: Store;
  canManageStores?: boolean;
  canManageProducts?: boolean;
  undeletableStoreId?: string;
  onSelectStore: (storeId: string) => void;
  onAddStore: (name: string) => void;
  onRenameStore: (storeId: string, name: string) => void;
  onDeleteStore: (storeId: string) => void;
  onAddSimpleProduct: (name: string) => void;
  onAddComposedProduct: (name: string, componentNames: string[]) => void;
  onRenameProduct: (productId: string, name: string) => void;
  onDeleteProduct: (productId: string) => void;
  onAddComponent: (productId: string, componentName: string) => void;
  onRenameComponent: (productId: string, componentId: string, name: string) => void;
  onDeleteComponent: (productId: string, componentId: string) => void;
  onDetachComponent: (productId: string, componentId: string) => void;
}

export function ManageView({
  stores,
  activeStore,
  canManageStores = true,
  canManageProducts = true,
  undeletableStoreId,
  onSelectStore,
  onAddStore,
  onRenameStore,
  onDeleteStore,
  onAddSimpleProduct,
  onAddComposedProduct,
  onRenameProduct,
  onDeleteProduct,
  onAddComponent,
  onRenameComponent,
  onDeleteComponent,
  onDetachComponent,
}: ManageViewProps) {
  const [newStoreName, setNewStoreName] = useState('');
  const [showAddSimple, setShowAddSimple] = useState(false);
  const [simpleName, setSimpleName] = useState('');
  const [showAddComposed, setShowAddComposed] = useState(false);
  const [composedName, setComposedName] = useState('');
  const [componentDrafts, setComponentDrafts] = useState<string[]>(['', '']);
  const [newCompByProduct, setNewCompByProduct] = useState<Record<string, string>>({});
  const [pendingDelete, setPendingDelete] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    destructive?: boolean;
    onConfirm: () => void;
  } | null>(null);

  const handleCreateStore = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newStoreName.trim();
    if (!trimmed) return;
    onAddStore(trimmed);
    setNewStoreName('');
  };

  const handleCreateSimple = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = simpleName.trim();
    if (!trimmed) return;
    onAddSimpleProduct(trimmed);
    setSimpleName('');
    setShowAddSimple(false);
  };

  const handleCreateComposed = (e: React.FormEvent) => {
    e.preventDefault();
    const name = composedName.trim();
    const comps = componentDrafts.map((c) => c.trim()).filter(Boolean);
    if (!name || comps.length === 0) return;
    onAddComposedProduct(name, comps);
    setComposedName('');
    setComponentDrafts(['', '']);
    setShowAddComposed(false);
  };

  const handleInlineAddComponent = (productId: string) => {
    const val = (newCompByProduct[productId] || '').trim();
    if (!val) return;
    onAddComponent(productId, val);
    setNewCompByProduct((prev) => ({...prev, [productId]: ''}));
  };

  return (
    <div className="space-y-5">
      {/* Stores management */}
      {(canManageStores || stores.length > 1) && (
        <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
          <div className="mb-4">
            <h2 className="font-display text-xl font-bold text-[#14231b]">Mes boutiques</h2>
            <p className="mt-0.5 text-sm text-[#52655a]">
              {canManageStores
                ? 'Gérez plusieurs points de vente avec des listes d’articles et recettes indépendantes.'
                : 'Sélectionnez la boutique à consulter ou à modifier.'}
            </p>
          </div>

          <div className="space-y-2.5">
            {stores.map((s) => {
              const isActive = s.id === activeStore.id;
              const isDeleteDisabled = stores.length < 2 || s.id === undeletableStoreId;
              return (
                <div
                  key={s.id}
                  className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center ${
                    isActive
                      ? 'border-[#075b35] bg-[#f4faf6]'
                      : 'border-[#dce8df] bg-white'
                  }`}
                >
                  <div className="flex flex-1 items-center gap-2">
                    {canManageStores ? (
                      <input
                        type="text"
                        value={s.name}
                        onChange={(e) => onRenameStore(s.id, e.target.value)}
                        aria-label={`Nom de la boutique ${s.name}`}
                        className="min-h-[42px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm font-medium text-[#14231b] focus:border-[#075b35] focus:outline-none"
                      />
                    ) : (
                      <p className="px-1 text-sm font-semibold text-[#14231b]">{s.name}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => onSelectStore(s.id)}
                        className="min-h-[40px] rounded-lg bg-[#eaf6ef] px-3 text-xs font-medium text-[#075b35] hover:bg-[#d8efe2] cursor-pointer whitespace-nowrap"
                      >
                        Sélectionner
                      </button>
                    )}
                    {canManageStores && (
                      <button
                        type="button"
                        disabled={isDeleteDisabled}
                        onClick={() =>
                          setPendingDelete({
                            title: `Supprimer « ${s.name} » ?`,
                            description:
                              'Cette boutique et toutes ses recettes enregistrées seront définitivement supprimées.',
                            onConfirm: () => onDeleteStore(s.id),
                          })
                        }
                        title={
                          s.id === undeletableStoreId
                            ? 'La boutique principale de la session ne peut pas être supprimée'
                            : undefined
                        }
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#fff0ee] px-3 text-xs font-medium text-[#b42318] transition-colors hover:bg-[#fee2de] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Supprimer
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {canManageStores && (
            <form onSubmit={handleCreateStore} className="mt-4 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={newStoreName}
                onChange={(e) => setNewStoreName(e.target.value)}
                placeholder="Nom de la nouvelle boutique…"
                className="min-h-[42px] flex-1 rounded-lg border border-[#cbd9ce] bg-white px-3.5 text-sm text-[#14231b] placeholder:text-[#6e8276] focus:border-[#075b35] focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
              />
              <button
                type="submit"
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#075b35] px-4 text-sm font-medium text-white transition-colors hover:bg-[#064b2d] cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Ajouter une boutique
              </button>
            </form>
          )}
        </section>
      )}

      {/* Articles management */}
      {canManageProducts && (
      <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#e8f0ea] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-[#14231b]">
              Articles de « {activeStore.name} »
            </h2>
            <p className="mt-0.5 text-sm text-[#52655a]">
              {activeStore.products.length}{' '}
              {activeStore.products.length > 1 ? 'articles configurés' : 'article configuré'}.
              Renommez, ajoutez ou retirez des articles simples ou composés.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddSimple((v) => !v);
                setShowAddComposed(false);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#075b35] px-3.5 text-xs font-medium text-white hover:bg-[#064b2d] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Article simple
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddComposed((v) => !v);
                setShowAddSimple(false);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#eaf6ef] px-3.5 text-xs font-medium text-[#075b35] hover:bg-[#d8efe2] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Article composé
            </button>
          </div>
        </div>

        {/* Inline add simple form */}
        {showAddSimple && (
          <form
            onSubmit={handleCreateSimple}
            className="mt-4 flex flex-col gap-2 rounded-xl border border-[#b9dec8] bg-[#f6faf7] p-4 sm:flex-row"
          >
            <input
              type="text"
              autoFocus
              value={simpleName}
              onChange={(e) => setSimpleName(e.target.value)}
              placeholder="Nom du nouvel article simple (ex. Huile 1L)"
              className="min-h-[42px] flex-1 rounded-lg border border-[#cbd9ce] bg-white px-3.5 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="min-h-[42px] rounded-lg bg-[#075b35] px-4 text-sm font-medium text-white hover:bg-[#064b2d] cursor-pointer whitespace-nowrap"
              >
                Ajouter
              </button>
              <button
                type="button"
                onClick={() => setShowAddSimple(false)}
                className="min-h-[42px] rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#4e6156] hover:bg-[#f4f7f4] cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </form>
        )}

        {/* Inline add composed form */}
        {showAddComposed && (
          <form
            onSubmit={handleCreateComposed}
            className="mt-4 space-y-3 rounded-xl border border-[#b9dec8] bg-[#f6faf7] p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[#14231b]">
                Nouvel article composé
              </h3>
              <button
                type="button"
                onClick={() => setShowAddComposed(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52655a] hover:bg-white cursor-pointer"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              type="text"
              autoFocus
              value={composedName}
              onChange={(e) => setComposedName(e.target.value)}
              placeholder="Nom du groupe (ex. Boissons, Épices, Pains…)"
              className="min-h-[42px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3.5 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
            />

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#475b4f]">Composants</p>
              {componentDrafts.map((val, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={val}
                    onChange={(e) =>
                      setComponentDrafts((prev) =>
                        prev.map((item, i) => (i === idx ? e.target.value : item))
                      )
                    }
                    placeholder={`Composant ${idx + 1}`}
                    className="min-h-[40px] flex-1 rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
                  />
                  {componentDrafts.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setComponentDrafts((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Retirer le composant ${idx + 1}`}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#b42318] hover:bg-[#fff0ee] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setComponentDrafts((prev) => [...prev, ''])}
                className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-[#075b35] hover:underline cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Ajouter une ligne de composant
              </button>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddComposed(false)}
                className="min-h-[40px] rounded-lg border border-[#cbd9ce] bg-white px-4 text-sm text-[#4e6156] hover:bg-[#f4f7f4] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#075b35] px-4 text-sm font-medium text-white hover:bg-[#064b2d] cursor-pointer"
              >
                Créer l’article composé
              </button>
            </div>
          </form>
        )}

        {/* Products list */}
        <div className="mt-4 space-y-3">
          {activeStore.products.map((product) => {
            const isComposed = product.type === 'composed';
            const components = product.components ?? [];

            return (
              <div
                key={product.id}
                className="rounded-xl border border-[#dce8df] bg-white p-3.5"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex-1">
                    <input
                      type="text"
                      value={product.name}
                      onChange={(e) => onRenameProduct(product.id, e.target.value)}
                      aria-label={`Nom de l’article ${product.name}`}
                      className="min-h-[40px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm font-medium text-[#14231b] focus:border-[#075b35] focus:outline-none"
                    />
                    <p className="mt-1 text-xs text-[#64786c]">
                      {isComposed
                        ? `Article composé · ${components.length} ${
                            components.length > 1 ? 'composants' : 'composant'
                          }`
                        : 'Article simple'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setPendingDelete({
                        title: `Retirer « ${product.name} » ?`,
                        description:
                          'Cet article ainsi que toutes ses recettes associées seront retirés de cette boutique.',
                        onConfirm: () => onDeleteProduct(product.id),
                      })
                    }
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#fff0ee] px-3 text-xs font-medium text-[#b42318] hover:bg-[#fee2de] cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Retirer
                  </button>
                </div>

                {isComposed && (
                  <div className="mt-3 space-y-2 rounded-lg border border-[#e3eee6] bg-[#f7faf8] p-3">
                    {components.map((comp) => (
                      <div key={comp.id} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                        <input
                          type="text"
                          value={comp.name}
                          onChange={(e) =>
                            onRenameComponent(product.id, comp.id, e.target.value)
                          }
                          aria-label={`Nom du composant ${comp.name}`}
                          className="min-h-[38px] min-w-[140px] flex-1 rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                title: `Déclasser « ${comp.name} » ?`,
                                description: `Ce composant sera retiré de « ${product.name} » et transformé en article simple indépendant. Tous ses montants déjà enregistrés seront conservés.`,
                                confirmLabel: 'Déclasser',
                                destructive: false,
                                onConfirm: () => onDetachComponent(product.id, comp.id),
                              })
                            }
                            title={`Déclasser ${comp.name} en article simple (conserve les montants)`}
                            aria-label={`Déclasser ${comp.name} en article simple`}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#b9dec8] bg-[#eaf6ef] px-2.5 text-xs font-medium text-[#075b35] hover:bg-[#d8efe2] cursor-pointer whitespace-nowrap"
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Déclasser</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                title: `Supprimer « ${comp.name} » ?`,
                                description: `Ce composant et ses montants seront définitivement supprimés de « ${product.name} ».`,
                                confirmLabel: 'Supprimer',
                                destructive: true,
                                onConfirm: () => onDeleteComponent(product.id, comp.id),
                              })
                            }
                            title={`Supprimer ${comp.name}`}
                            aria-label={`Supprimer ${comp.name}`}
                            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg bg-[#fff0ee] text-[#b42318] hover:bg-[#fee2de] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={newCompByProduct[product.id] || ''}
                        onChange={(e) =>
                          setNewCompByProduct((prev) => ({
                            ...prev,
                            [product.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleInlineAddComponent(product.id);
                          }
                        }}
                        placeholder="Nouveau composant…"
                        className="min-h-[38px] flex-1 rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleInlineAddComponent(product.id)}
                        className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg bg-[#eaf6ef] px-3 text-xs font-medium text-[#075b35] hover:bg-[#d8efe2] cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Ajouter
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={pendingDelete?.title || ''}
        description={pendingDelete?.description || ''}
        confirmLabel={pendingDelete?.confirmLabel ?? 'Supprimer'}
        destructive={pendingDelete?.destructive ?? true}
        onConfirm={() => pendingDelete?.onConfirm()}
        onClose={() => setPendingDelete(null)}
      />
    </div>
  );
}
