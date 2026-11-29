import { useDroppable, useDraggable, DndContext, DragOverlay, DragStartEvent, DragEndEvent, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core';
import { handleImageError } from '@/lib/image-expiry';
import { CSS } from '@dnd-kit/utilities';
import { 
  ContextMenu, 
  ContextMenuContent, 
  ContextMenuItem, 
  ContextMenuTrigger,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from "./ui/context-menu";
import { InventoryItem, Recipe, Grimoire, User, Rarity } from '@/lib/types';
import { Archive, CircleHelp, Plus, Tag, User as UserIcon } from 'lucide-react';
import { Dispatch, SetStateAction, useEffect, useMemo, useState } from 'react';
import { CardSelection } from './recipe-card';
import { 
  Dialog, 
  DialogContent, 
  DialogTitle, 
  DialogDescription 
} from "./ui/dialog";
import { useI18n } from '@/context/i18n-context';
import { thumbnailUrl } from '@/lib/image-url';

function InventoryDropZone({ id, label, icon: Icon }: { id: string, label: string, icon: any }) {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div
      ref={setNodeRef}
      className={`flex items-center gap-3 p-3 rounded-lg border-2 border-dashed transition-all
        ${isOver 
          ? 'border-amber-500 bg-amber-500/20 scale-105 shadow-lg' 
          : 'border-slate-700 bg-slate-800/50 hover:border-slate-500'}`}
    >
      <Icon size={18} className={isOver ? 'text-amber-500' : 'text-slate-400'} />
      <span className={`text-sm font-medium ${isOver ? 'text-amber-500' : 'text-slate-200'}`}>
        {label}
      </span>
    </div>
  );
}

function ItemComponent ({ item, recipe, rarities, showFoodInfo, isDraggable }: { item: InventoryItem, recipe: Recipe | undefined, rarities: Rarity[], showFoodInfo: boolean, isDraggable: boolean }) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: item.id,
    data: item
  });
  // touch-action "manipulation": Scrollen bleibt möglich, Drag startet auf Touch erst nach kurzem Halten (TouchSensor)
  const style = isDraggable ? { transform: CSS.Translate.toString(transform), opacity: isDragging ? 0.4 : 1, touchAction: 'manipulation' as const } : {};
  const dragClasses = isDraggable ? "cursor-grab active:cursor-grabbing" : "";
  const draggableProps = isDraggable ? { ref: setNodeRef, style, ...listeners, ...attributes } : {};

  const meta = typeof item.metadata === "string" && item.metadata.trim() !== "" ? JSON.parse(item.metadata) : (item.metadata || {});
  const isQuestItem = Boolean(meta?.isQuestItem) || false;
  const isForSale = Boolean(meta?.isForSale);
  // Quest-Item: goldener Rahmen; Ware: grüner Rahmen + Preisschild (Quest-Rahmen hat Vorrang)
  const border = isQuestItem ? '1px solid gold' : isForSale ? '1px solid #10b981' : 'none';
  const foodLevel: string = (showFoodInfo || item.id == "-9999") ? meta.food ?? 0 : "";

  const color = rarities?.find(r => r.id == recipe?.rarityId)?.color ?? "none";
  const title = rarities?.find(r => r.id == recipe?.rarityId)?.name ?? "-";

  return (
      <div {...draggableProps} data-testid="inventory-item" data-item-name={item.name} data-quantity={item.quantity} data-for-sale={isForSale || undefined} className={`w-full h-full p-1 relative group ${dragClasses}`}>
      {item.image ? (
          <img onError={handleImageError} src={thumbnailUrl(item.image)} alt={item.name} draggable={false} className="w-full h-full object-contain rounded" style={{ border }}/>
        ) : (
          <div className="w-full h-full bg-amber-900/20 rounded flex items-center justify-center" style={{ border }}>
            <CircleHelp size={20} className="text-amber-500/40" />
          </div>
        )}
        <span className="absolute bottom-1.5 left-1.5 bg-background/80 px-1 rounded text-[10px] font-bold border truncate max-w-[80%]">
          {item.name}
        </span>
        <span className="absolute top-1.5 right-1.5 bg-background/80 px-1 rounded text-[10px] font-bold border">
          {item.id == "-9999" ? (<>{foodLevel} {t("Food")}</>) : (<>x{item.quantity} {showFoodInfo ? `je ${foodLevel} ${t("Food")}` : ""}</>)}
        </span>
        {isForSale && (
          <span
            data-testid="for-sale-badge"
            className="absolute bottom-1.5 right-1.5 bg-emerald-600/90 text-white rounded p-0.5"
            title={item.value ? `${t('ForSale')} · ${item.value}` : t('ForSale')}
          >
            <Tag size={10} aria-label={t('ForSale')} />
          </span>
        )}
        <span 
          className="absolute top-1.5 left-1.5 w-2 h-2 rounded-full"
          style={{ backgroundColor: color }}
          title={title}
        />
    </div>
  );
}

function DraggableItem({ item, recipe, rarities, showFoodInfo }: { item: InventoryItem, recipe: Recipe | undefined, rarities: Rarity[], showFoodInfo: boolean }) {
  return <ItemComponent item={item} recipe={recipe} rarities={rarities} showFoodInfo={showFoodInfo} isDraggable={true}/>
}

function NonDraggableItem({ item, recipe, rarities, showFoodInfo }: { item: InventoryItem, recipe: Recipe | undefined, rarities: Rarity[], showFoodInfo: boolean }) {
  return <ItemComponent item={item} recipe={recipe} rarities={rarities} showFoodInfo={showFoodInfo} isDraggable={false}/>
}

interface InventoryGridProps {
  capacity: number;
  items: InventoryItem[];
  onAddClick: (slot: number) => void;
  onSplitClick: (item: InventoryItem, inventoryName: string) => void;
  onMoveItem: (item: InventoryItem, newSlot: number, inventoryName: string) => void;
  onSendToPlayer: (item: InventoryItem, targetPlayerName: string) => void;
  onSendToInventory: (item: InventoryItem, targetInvName: string | null) => void;
  onDeleteItem: (item: InventoryItem) => void;
  onChangeAmount: (item: InventoryItem) => void;
  onEditItem: ((item: InventoryItem) => void) | null;
  otherInventories: any;
  campaignPlayers: User[];
  grimoire: Grimoire;
  currentInventory?: string;
  inventoryType?: 'normal' | 'food' | 'currentEquipment' | 'key'
  hasDraggableItems: boolean
}


// --- Grid Komponente ---
export function InventoryGrid({ capacity, items: rawItems, onAddClick, onSplitClick, onMoveItem, onSendToPlayer, onSendToInventory, onDeleteItem, onChangeAmount, onEditItem, otherInventories, campaignPlayers, grimoire, hasDraggableItems, currentInventory = "default", inventoryType = "normal"}: InventoryGridProps) {
  const { t } = useI18n();
  const [activeItem, setActiveItem] = useState<InventoryItem | null>(null);
  const [activeDetailItem, setActiveDetailItem] = useState<InventoryItem | null>(null);
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);

  // Essen/Schlüssel werden lückenlos angezeigt. Kopien statt die Items des Aufrufers zu verändern
  // (sonst landen dieselben Objekte im Hauptinventar auf falschen Slots).
  const items = useMemo(
    () => inventoryType === 'food' || inventoryType === 'key'
      ? rawItems.map((item, index) => ({ ...item, slotNumber: index }))
      : rawItems,
    [rawItems, inventoryType],
  );

  const placedItems = items.filter(it => !it.isTemporary);
  const filledSlotsCount = placedItems.length;
  const highestSlot = placedItems.reduce((max, it) => Math.max(max, Number(it.slotNumber) || 0), -1);

  /**
   * Angezeigte Slots: mindestens 15, auf jeden Fall bis zum höchsten belegten Slot (+1 frei dahinter),
   * höchstens die Kapazität. Früher zählte nur die Anzahl der Items – ein Item auf Platz 50 blieb unsichtbar.
   */
  const displaySize = useMemo(() => {
    if (capacity < 15)
      return capacity;
    return Math.min(Math.max(15, filledSlotsCount + 1, highestSlot + 2), capacity);
  }, [filledSlotsCount, highestSlot, capacity]);

  // Maus: Drag erst ab 5 px Bewegung (Klick/Kontextmenü bleiben nutzbar).
  // Touch: Drag erst nach 250 ms Halten, vorher scrollt die Seite normal (wichtig für Android).
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveItem(event.active.data.current as InventoryItem);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveItem(null); 

    if (!over) return;

    const item = active.data.current as InventoryItem;
    const overId = over.id.toString();

    if (overId.startsWith('target-player-')) {
      onSendToPlayer(item, overId.replace('target-player-', ''));
    } 

    else if (overId.startsWith('target-inv-')) {
      const invName = overId.replace('target-inv-', '');
      onSendToInventory(item, invName === 'default' ? null : invName);
    } 

    else {
      const targetSlot = parseInt(overId);
      if (!isNaN(targetSlot)) {
        onMoveItem(item, targetSlot, currentInventory);
      }
    }
  };

  return (
    <>
      <Dialog open={isItemModalOpen && activeDetailItem != null} onOpenChange={setIsItemModalOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden border-none bg-slate-900 shadow-2xl"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            document.body.style.pointerEvents = 'auto';
          }}
          onInteractOutside={(e) => {
            document.body.style.pointerEvents = 'auto';
          }}>
          <div className="sr-only">
            <DialogTitle>{activeDetailItem?.name}</DialogTitle>
            <DialogDescription>{t('Item Details')}</DialogDescription>
          </div>

          {activeDetailItem && (
            <CardSelection
              item={activeDetailItem}
              grimoire={grimoire}
              permissionLevel="full"
              canOpenMore={false}
            />
          )}
        </DialogContent>
      </Dialog>
    
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <div className="space-y-4">
          
          {/* Drop-Zonen: Nur sichtbar wenn activeItem existiert */}
          <div className={`grid grid-cols-2 md:grid-cols-4 gap-3 transition-all duration-300 ease-in-out overflow-hidden ${
            activeItem ? 'opacity-100 max-h-40 mb-6' : 'opacity-0 max-h-0 mb-0 pointer-events-none'
          }`}>
            {otherInventories.filter((inv: any) => inv.name !== currentInventory).map((inv: any) => (
              <InventoryDropZone
                key={`inv-${inv.name}`}
                id={`target-inv-${inv.name}`}
                label={t('Move to {{name}}', { name: inv.name })}
                icon={Archive}
              />
            ))}
            {campaignPlayers?.map((p: any) => (
              <InventoryDropZone
                key={`player-${p.username}`}
                id={`target-player-${p.username}`}
                label={t('Give to {{name}}', { name: p.username })}
                icon={UserIcon}
              />
            ))}
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
            {Array.from({ length: displaySize }).map((_, i) => (
              <GridCell 
                key={i} 
                index={i} 
                item={items.find((it: any) => it.slotNumber === i && !it.isTemporary) ?? null} 
                campaignPlayers={campaignPlayers} 
                otherInventories={otherInventories} 
                onSendToPlayer={onSendToPlayer} 
                onSendToInventory={onSendToInventory}
                onDeleteItem={onDeleteItem}
                onSplitClick={onSplitClick}
                onAddClick={(inventoryType == 'food' || inventoryType == 'key') ? null : onAddClick}
                onChangeAmount={onChangeAmount}
                onEditItem={onEditItem}
                onModalOpen={setIsItemModalOpen}
                onDetailItem={setActiveDetailItem}
                currentInventory={currentInventory} 
                recipe={
                  grimoire.recipes.find((r: any) => 
                    r.id === items.find((it: any) => it.slotNumber === i && !it.isTemporary)?.recipeId
                  )
                }
                rarities={grimoire.rarities}
                showFoodInfo={inventoryType == 'food'}
                hasDraggableItems={hasDraggableItems}  />
            ))}
             {(inventoryType == 'food' || inventoryType == 'key') &&
              <GridCell 
                key={`add-field-${inventoryType}`}
                index={99999} 
                item={null}
                onSendToPlayer={null} 
                onSendToInventory={null}
                onDeleteItem={null}
                onSplitClick={null}
                onAddClick={onAddClick}
                onChangeAmount={null}
                onEditItem={null}
                onModalOpen={setIsItemModalOpen}
                onDetailItem={setActiveDetailItem}
                currentInventory={currentInventory} 
                rarities={grimoire.rarities}
                hasDraggableItems={hasDraggableItems}  />
            }
          </div>
        </div>
        <div className="space-y-4">
          <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
            {items.filter((it: any) => it.isTemporary === 1 || it.isTemporary === true || it.slotNumber >= capacity).map((item: any) => (
              <GridCell 
                key={item.id} 
                index={item.slotNumber} 
                item={item}
                campaignPlayers={campaignPlayers} 
                otherInventories={otherInventories} 
                onSendToPlayer={onSendToPlayer} 
                onSendToInventory={onSendToInventory}
                onDeleteItem={onDeleteItem}
                onSplitClick={onSplitClick}
                onAddClick={onAddClick}
                onChangeAmount={onChangeAmount}
                onEditItem={onEditItem}
                onModalOpen={setIsItemModalOpen}
                onDetailItem={setActiveDetailItem}
                currentInventory={currentInventory}
                recipe={grimoire.recipes.find((g: Recipe) => g.id === item.recipeId)}
                rarities={grimoire.rarities}
                isTemporary={true}
                hasDraggableItems={hasDraggableItems} />
            ))
          }
          </div>
        </div>

        <DragOverlay>
          {activeItem ? (
            <div className="w-16 h-16 bg-amber-900/40 border-2 border-amber-500 rounded-md p-1 opacity-80 cursor-grabbing">
              {activeItem.image
                ? <img onError={handleImageError} src={thumbnailUrl(activeItem.image)} alt={activeItem.name} className="w-full h-full object-contain" />
                : <CircleHelp size={20} className="m-auto h-full text-amber-500/40" />}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </>
  );
}

interface InventoryGridCellProps {
  index: number;
  item: InventoryItem | null;
  onAddClick: ((slot: number) => void) | null;
  onSplitClick: ((item: InventoryItem, inventoryName: string) => void) | null;
  onMoveItem?: ((item: InventoryItem, newSlot: number, inventoryName: string) => void) | null;
  onSendToPlayer: ((item: InventoryItem, targetPlayerName: string) => void) | null;
  onSendToInventory: ((item: InventoryItem, targetInvName: string | null) => void) | null;
  onDeleteItem: ((item: InventoryItem) => void) | null;
  onChangeAmount: ((item: InventoryItem) => void) | null;
  onEditItem: ((item: InventoryItem) => void) | null;
  otherInventories?: any;
  campaignPlayers?: User[];
  currentInventory?: string;
  onModalOpen: Dispatch<SetStateAction<boolean>>;
  onDetailItem: Dispatch<SetStateAction<InventoryItem | null>>;
  recipe?: Recipe | undefined;
  rarities: Rarity[];
  isTemporary?: boolean;
  showFoodInfo?: boolean;
  hasDraggableItems: boolean;
}

function GridCell({ index, item, onAddClick, onSplitClick, onSendToPlayer, onSendToInventory, onDeleteItem, onEditItem, campaignPlayers, otherInventories, onModalOpen, onDetailItem, onChangeAmount, currentInventory, recipe, rarities, hasDraggableItems, isTemporary = false, showFoodInfo=  false }: InventoryGridCellProps) {
  const { t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({ 
    id: index.toString(),
    disabled: isTemporary 
  });
  // Eigenes Kontextmenü nur für echte Items (virtuelle Sammel-Blöcke haben negative IDs)
  const menuDisabled = !item || Number(item.id) < -100;

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger disabled={menuDisabled}>
          <div ref={setNodeRef}
            // Ohne eigenes Menü (leerer Slot, Sammel-Block) auch das Browser-Menü („Bild kopieren“) unterdrücken
            onContextMenu={menuDisabled ? (e) => e.preventDefault() : undefined}
            data-testid={isTemporary ? 'inventory-slot-temporary' : `inventory-slot-${index}`} className={`aspect-square rounded-md flex items-center justify-center border-2 transition-all relative overflow-hidden
            ${item ? 'border-amber-900/40 bg-amber-900/5' : onAddClick != null ? 'border-gray-500 border-dashed cursor-pointer hover:border-amber-500/50 hover:bg-amber-500/5' : 'border-gray-500 border-dashed hover:border-amber-500/50 hover:bg-amber-500/5'}
            ${isOver && !isTemporary ? 'bg-amber-500/20 border-amber-500' : ''}
            ${isTemporary ? 'border-gray-600 bg-slate-950/50' : ''}`}
            onClick={() => (!item && !isTemporary && onAddClick) && onAddClick(index)}>

            {item ? (
              <div className="relative z-0 w-full h-full"> 
                {hasDraggableItems 
                  ? <DraggableItem item={item} recipe={recipe} rarities={rarities} showFoodInfo={showFoodInfo} /> 
                  : <NonDraggableItem item={item} recipe={recipe} rarities={rarities} showFoodInfo={showFoodInfo} />
                }
              </div> ) : 
              (!isTemporary && onAddClick != null && <Plus size={16} className="text-gray-500" />)}

                {isTemporary && (
                  <>
                    <div className="absolute inset-0 pointer-events-none z-[50] m-1 rounded-sm border-2 border-gray-500/40 border-dashed"
                      style={{ 
                        background: 'repeating-linear-gradient(45deg, rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.5) 5px, rgba(100, 100, 100, 0.65) 5px, rgba(100, 100, 100, 0.32) 10px)',
                        mixBlendMode: 'multiply' 
                      }} 
                    />
                  </>
                )}
          </div>
        </ContextMenuTrigger>

        {item && (
          <ContextMenuContent className="w-56 bg-slate-900 text-slate-100 border-slate-700">
            <ContextMenuItem className="focus:bg-slate-800 focus:text-amber-400" onClick={() => {onDetailItem(item); onModalOpen(true);}}>
              {t('View Details')}
            </ContextMenuItem>
            <ContextMenuItem className="focus:bg-slate-800 focus:text-amber-400" onClick={() => {(item && onEditItem) && onEditItem(item);}}>
              {t('Edit')}
            </ContextMenuItem>
            <ContextMenuSeparator className="bg-slate-700" />
            
            {Number(item.quantity) > 1 && (
              <ContextMenuItem className="focus:bg-slate-800 focus:text-amber-400" onClick={() => {(item && !isTemporary && onSplitClick) && onSplitClick(item,currentInventory ?? "");}}>
                <div className="flex items-center justify-between w-full">
                  {t('Split stack')}
                  <span className="text-xs opacity-50">{item.quantity}x</span>
                </div>
              </ContextMenuItem>
            )}

            <ContextMenuItem className="focus:bg-slate-800 focus:text-amber-400" onClick={() => {(item && !isTemporary && onChangeAmount) && onChangeAmount(item);}}>
              <div className="flex items-center justify-between w-full">
                {t('Change Amount')}
                <span className="text-xs opacity-50">+</span>
              </div>
            </ContextMenuItem>

            <ContextMenuSub>
              <ContextMenuSubTrigger className="focus:bg-slate-800">{t('Send to Player')}</ContextMenuSubTrigger>
              <ContextMenuSubContent className="bg-slate-900 border-slate-700">
                {campaignPlayers?.map((p: any) => (
                  <ContextMenuItem key={p.username} onClick={() => {(item && !isTemporary && onSendToPlayer) && onSendToPlayer(item, p.username)}}>{p.username}</ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>

            <ContextMenuSub>
              <ContextMenuSubTrigger className="focus:bg-slate-800">{t('Move to Inventory')}</ContextMenuSubTrigger>
              <ContextMenuSubContent className="bg-slate-900 border-slate-700">
                {otherInventories?.filter((p: any) => p.name !== currentInventory).map((p: any) => (
                  <ContextMenuItem key={p.name} onClick={() => {(item && !isTemporary && onSendToInventory) && onSendToInventory(item, p.name)}}>{p.name}</ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>

            <ContextMenuSeparator className="bg-slate-700" />
            <ContextMenuItem className="text-red-400 focus:bg-red-950" onClick={() => {(item && !isTemporary && onDeleteItem) && onDeleteItem(item)}}>{t('Delete')}</ContextMenuItem>
          </ContextMenuContent>
        )}
      </ContextMenu>
    </>
  );
}