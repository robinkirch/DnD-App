import { useDroppable, useDraggable, DndContext, DragOverlay, DragStartEvent, DragEndEvent, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, pointerWithin, rectIntersection, type CollisionDetection } from '@dnd-kit/core';

/**
 * Ziel = Feld unter dem Zeiger (Maus/Finger). Der Standard (Überschneidung der Drag-Vorschau) traf je nach
 * Fenster- und Feldgröße das Feld oben links, weil die Vorschau fest 64 px groß ist und an der Ecke hängt.
 * Ohne Zeiger (Tastatur) wie bisher über die Überschneidung.
 */
const pointerFirst: CollisionDetection = args => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : rectIntersection(args);
};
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
import { Archive, BowArrow, CircleHelp, Plus, Tag, User as UserIcon } from 'lucide-react';
import { MAX_PLAYER_INVENTORY_SIZE, ammoSlotIndex } from '@tavern/shared';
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
          ? 'border-primary bg-primary/20 scale-105 shadow-lg'
          : 'border-input bg-card hover:border-primary'}`}
    >
      <Icon size={18} className={isOver ? 'text-primary' : 'text-muted-foreground'} />
      <span className={`text-sm font-medium ${isOver ? 'text-primary' : 'text-foreground'}`}>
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
          <div className="w-full h-full bg-card rounded flex items-center justify-center" style={{ border }}>
            <CircleHelp size={20} className="text-primary/40" />
          </div>
        )}
        <span className="absolute bottom-1.5 left-1.5 bg-background/80 px-1 rounded text-xs font-bold border truncate max-w-[80%]">
          {item.name}
        </span>
        <span className="absolute top-1.5 right-1.5 bg-background/80 px-1 rounded text-xs font-bold border">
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
  /** `null`: Platz wählt das Backend (Essens- und Schlüsselbeutel). */
  onAddClick: (slot: number | null) => void;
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
  /** Munitionsplätze („Köcher“) unter dem Raster – im selben Drag-&-Drop-Bereich. Nur Spieler-Hauptinventare. */
  ammo?: GridAmmo;
}

export interface GridAmmo {
  /** Name des Bereichs (Kampagnen-Einstellung, z. B. „Köcher“). */
  name: string;
  /** Anzahl Plätze (0 = ausgeblendet). */
  slots: number;
  /** Items auf den Plätzen (Slot -100, -101, …). */
  items: InventoryItem[];
  /** Darf das Item hinein (Munitions-Kategorie)? */
  accepts: (item: InventoryItem) => boolean;
  /** Item auf Platz `slot` legen; ohne `slot` wählt das Backend (gleiche Munition, sonst erster freier). */
  onPlace: (item: InventoryItem, slot?: number) => void;
}


// --- Grid Komponente ---
export function InventoryGrid({ capacity, items: rawItems, onAddClick, onSplitClick, onMoveItem, onSendToPlayer, onSendToInventory, onDeleteItem, onChangeAmount, onEditItem, otherInventories, campaignPlayers, grimoire, hasDraggableItems, currentInventory = "default", inventoryType = "normal", ammo}: InventoryGridProps) {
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

  // Nie mehr Plätze zeichnen als das: ein Item auf Platz 99999 legte sonst den Browser lahm. Es erscheint dann unter dem Raster.
  const gridLimit = Math.min(capacity, MAX_PLAYER_INVENTORY_SIZE);
  const placedItems = items.filter(it => !it.isTemporary && !(Number(it.slotNumber) >= gridLimit));
  const filledSlotsCount = placedItems.length;
  const highestSlot = placedItems.reduce((max, it) => Math.max(max, Number(it.slotNumber) || 0), -1);

  /**
   * Angezeigte Slots: mindestens 15, auf jeden Fall bis zum höchsten belegten Slot (+1 frei dahinter),
   * höchstens die Kapazität. Früher zählte nur die Anzahl der Items – ein Item auf Platz 50 blieb unsichtbar.
   */
  const displaySize = useMemo(() => {
    if (capacity < 15)
      return capacity;
    return Math.min(Math.max(15, filledSlotsCount + 1, highestSlot + 2), gridLimit);
  }, [filledSlotsCount, highestSlot, capacity, gridLimit]);

  /** Erster freier Slot im Raster (für „Zurück ins Inventar“ aus dem Köcher). */
  const firstFreeSlot = () => {
    const used = new Set(placedItems.map(it => Number(it.slotNumber)));
    for (let slot = 0; slot < capacity; slot++) if (!used.has(slot)) return slot;
    return undefined;
  };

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

    if (overId.startsWith('ammo-')) {
      const index = parseInt(overId.replace('ammo-', ''), 10);
      if (ammo && !isNaN(index) && ammoSlotIndex(item.slotNumber) !== index) ammo.onPlace(item, index);
      return;
    }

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
        <DialogContent className="max-w-md p-0 overflow-hidden border-none bg-popover shadow-2xl"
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

      <DndContext sensors={sensors} collisionDetection={pointerFirst} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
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
                label={t('Give to {{name}}', { name: p.characterName || p.username })}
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
                ammo={ammo}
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
                onAddClick={() => onAddClick(null)}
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
            {items.filter((it: any) => it.isTemporary === 1 || it.isTemporary === true || it.slotNumber >= gridLimit).map((item: any) => (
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
                ammo={ammo}
                hasDraggableItems={hasDraggableItems} />
            ))
          }
          </div>
        </div>

        {ammo && ammo.slots > 0 && (
          <AmmoBar
            ammo={ammo}
            grimoire={grimoire}
            hasDraggableItems={hasDraggableItems}
            onDetail={item => { setActiveDetailItem(item); setIsItemModalOpen(true); }}
            onChangeAmount={onChangeAmount}
            onDeleteItem={onDeleteItem}
            freeSlot={firstFreeSlot}
            onBackToInventory={(item, slot) => onMoveItem(item, slot, currentInventory)}
          />
        )}

        <DragOverlay>
          {activeItem ? (
            <div className="w-16 h-16 bg-card border-2 border-primary rounded-md p-1 opacity-80 cursor-grabbing">
              {activeItem.image
                ? <img onError={handleImageError} src={thumbnailUrl(activeItem.image)} alt={activeItem.name} className="w-full h-full object-contain" />
                : <CircleHelp size={20} className="m-auto h-full text-primary/40" />}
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
  ammo?: GridAmmo;
}

function GridCell({ index, item, onAddClick, onSplitClick, onSendToPlayer, onSendToInventory, onDeleteItem, onEditItem, campaignPlayers, otherInventories, onModalOpen, onDetailItem, onChangeAmount, currentInventory, recipe, rarities, hasDraggableItems, isTemporary = false, showFoodInfo=  false, ammo }: InventoryGridCellProps) {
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
            ${item ? 'border-input bg-card' : onAddClick != null ? 'border-input border-dashed cursor-pointer hover:border-primary/50 hover:bg-primary/5' : 'border-input border-dashed hover:border-primary/50 hover:bg-primary/5'}
            ${isOver && !isTemporary ? 'bg-primary/20 border-primary' : ''}
            ${isTemporary ? 'border-input bg-muted/60' : ''}
            ${(item as any)?.isOverweight ? 'border-red-500/70 border-dashed' : ''}`}
            data-overweight={(item as any)?.isOverweight ? 'true' : undefined}
            onClick={() => (!item && !isTemporary && onAddClick) && onAddClick(index)}>

            {item ? (
              <div className="relative z-0 w-full h-full">
                {hasDraggableItems
                  ? <DraggableItem item={item} recipe={recipe} rarities={rarities} showFoodInfo={showFoodInfo} />
                  : <NonDraggableItem item={item} recipe={recipe} rarities={rarities} showFoodInfo={showFoodInfo} />
                }
              </div> ) :
              (!isTemporary && onAddClick != null && <Plus size={16} className="text-muted-foreground" />)}

                {(item as any)?.isOverweight && (
                  <span className="absolute bottom-0 inset-x-0 z-[60] bg-red-700/85 text-xs leading-tight text-white text-center pointer-events-none" title={t('Too heavy: beyond the carrying capacity, counts as temporary')}>
                    {t('too heavy')}
                  </span>
                )}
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
          <ContextMenuContent className="w-56 bg-popover text-foreground border-input">
            <ContextMenuItem className="focus:bg-accent focus:text-primary" onClick={() => {onDetailItem(item); onModalOpen(true);}}>
              {t('View Details')}
            </ContextMenuItem>
            <ContextMenuItem className="focus:bg-accent focus:text-primary" onClick={() => {(item && onEditItem) && onEditItem(item);}}>
              {t('Edit')}
            </ContextMenuItem>
            <ContextMenuSeparator className="bg-border" />

            {Number(item.quantity) > 1 && (
              <ContextMenuItem className="focus:bg-accent focus:text-primary" onClick={() => {(item && !isTemporary && onSplitClick) && onSplitClick(item,currentInventory ?? "");}}>
                <div className="flex items-center justify-between w-full">
                  {t('Split stack')}
                  <span className="text-xs opacity-50">{item.quantity}x</span>
                </div>
              </ContextMenuItem>
            )}

            <ContextMenuItem className="focus:bg-accent focus:text-primary" onClick={() => {(item && !isTemporary && onChangeAmount) && onChangeAmount(item);}}>
              <div className="flex items-center justify-between w-full">
                {t('Change Amount')}
                <span className="text-xs opacity-50">+</span>
              </div>
            </ContextMenuItem>

            {ammo && ammo.slots > 0 && ammo.accepts(item) && (
              <ContextMenuItem className="focus:bg-accent focus:text-primary" data-testid="menu-to-ammo" onClick={() => ammo.onPlace(item)}>
                <div className="flex items-center justify-between w-full">
                  {t('Put in {{name}}', { name: ammo.name })}
                  <BowArrow size={14} className="opacity-60" />
                </div>
              </ContextMenuItem>
            )}

            <ContextMenuSub>
              <ContextMenuSubTrigger className="focus:bg-accent">{t('Send to Player')}</ContextMenuSubTrigger>
              <ContextMenuSubContent className="bg-popover border-input">
                {campaignPlayers?.map((p: any) => (
                  <ContextMenuItem key={p.username} onClick={() => {(item && !isTemporary && onSendToPlayer) && onSendToPlayer(item, p.username)}}>{p.characterName || p.username}</ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>

            <ContextMenuSub>
              <ContextMenuSubTrigger className="focus:bg-accent">{t('Move to Inventory')}</ContextMenuSubTrigger>
              <ContextMenuSubContent className="bg-popover border-input">
                {otherInventories?.filter((p: any) => p.name !== currentInventory).map((p: any) => (
                  <ContextMenuItem key={p.name} onClick={() => {(item && !isTemporary && onSendToInventory) && onSendToInventory(item, p.name)}}>{p.name}</ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>

            <ContextMenuSeparator className="bg-border" />
            <ContextMenuItem className="text-destructive focus:bg-destructive focus:text-destructive-foreground" onClick={() => {(item && !isTemporary && onDeleteItem) && onDeleteItem(item)}}>{t('Delete')}</ContextMenuItem>
          </ContextMenuContent>
        )}
      </ContextMenu>
    </>
  );
}

// --- Munitionsplätze („Köcher“) ---

interface AmmoBarProps {
  ammo: GridAmmo;
  grimoire: Grimoire;
  hasDraggableItems: boolean;
  onDetail: (item: InventoryItem) => void;
  onChangeAmount: (item: InventoryItem) => void;
  onDeleteItem: (item: InventoryItem) => void;
  freeSlot: () => number | undefined;
  onBackToInventory: (item: InventoryItem, slot: number) => void;
}

/** Leiste mit den Munitionsplätzen eines Spielers. Ablegen per Drag & Drop oder Kontextmenü („In … legen“). */
function AmmoBar({ ammo, grimoire, hasDraggableItems, ...handlers }: AmmoBarProps) {
  return (
    <div className="mt-6 rounded-xl border p-4" data-testid="ammo-bar">
      <h4 className="text-xs font-bold uppercase mb-3 flex items-center gap-2">
        <BowArrow size={14} /> {ammo.name}
      </h4>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: ammo.slots }).map((_, index) => {
          const item = ammo.items.find(it => ammoSlotIndex(it.slotNumber) === index) ?? null;
          return (
            <AmmoSlot key={index} index={index} item={item} hasDraggableItems={hasDraggableItems}
              recipe={item ? grimoire.recipes.find(r => r.id === item.recipeId) : undefined} rarities={grimoire.rarities} {...handlers} />
          );
        })}
      </div>
    </div>
  );
}

function AmmoSlot({ index, item, recipe, rarities, hasDraggableItems, onDetail, onChangeAmount, onDeleteItem, freeSlot, onBackToInventory }: {
  index: number;
  item: InventoryItem | null;
  recipe: Recipe | undefined;
  rarities: Rarity[];
} & Omit<AmmoBarProps, 'ammo' | 'grimoire'>) {
  const { t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({ id: `ammo-${index}` });
  const free = freeSlot();

  return (
    <ContextMenu>
      <ContextMenuTrigger disabled={!item}>
        <div ref={setNodeRef} data-testid={`ammo-slot-${index}`} onContextMenu={!item ? e => e.preventDefault() : undefined}
          className={`w-16 h-16 sm:w-20 sm:h-20 rounded-md flex items-center justify-center border-2 transition-all relative overflow-hidden
            ${item ? 'border-input bg-card' : 'border-input border-dashed'}
            ${isOver ? 'bg-primary/20 border-primary' : ''}`}>
          {item
            ? <div className="relative z-0 w-full h-full">
                {hasDraggableItems
                  ? <DraggableItem item={item} recipe={recipe} rarities={rarities} showFoodInfo={false} />
                  : <NonDraggableItem item={item} recipe={recipe} rarities={rarities} showFoodInfo={false} />}
              </div>
            : <BowArrow size={16} className="text-muted-foreground" />}
        </div>
      </ContextMenuTrigger>
      {item && (
        <ContextMenuContent className="w-56 bg-popover text-foreground border-input">
          <ContextMenuItem className="focus:bg-accent focus:text-primary" onClick={() => onDetail(item)}>{t('View Details')}</ContextMenuItem>
          <ContextMenuItem className="focus:bg-accent focus:text-primary" onClick={() => onChangeAmount(item)}>{t('Change Amount')}</ContextMenuItem>
          <ContextMenuItem className="focus:bg-accent focus:text-primary" disabled={free === undefined} data-testid="menu-from-ammo"
            onClick={() => free !== undefined && onBackToInventory(item, free)}>
            {t('Back to inventory')}
          </ContextMenuItem>
          <ContextMenuSeparator className="bg-border" />
          <ContextMenuItem className="text-destructive focus:bg-destructive focus:text-destructive-foreground" onClick={() => onDeleteItem(item)}>{t('Delete')}</ContextMenuItem>
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}
