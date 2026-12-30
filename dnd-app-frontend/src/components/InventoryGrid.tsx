import { useDroppable, useDraggable, DndContext, DragOverlay, DragStartEvent, DragEndEvent, MeasuringStrategy, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, pointerWithin, rectIntersection, type CollisionDetection } from '@dnd-kit/core';

/**
 * Ziel = Feld unter dem Zeiger (Maus/Finger). Der Standard (Überschneidung der Drag-Vorschau) traf je nach
 * Fenster- und Feldgröße das Feld oben links, weil die Vorschau fest 64 px groß ist und an der Ecke hängt.
 * Ohne Zeiger (Tastatur) wie bisher über die Überschneidung.
 */
const pointerFirst: CollisionDetection = args => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : rectIntersection(args);
};

/**
 * Ziele während des Ziehens alle 100 ms neu messen: Beim Start klappen oben die Ablagefelder auf (Animation) und
 * schieben alles darunter nach unten (Beutel, Köcher, Ausrüstung). Nur zu Beginn gemessen lag das Ziel danach
 * bis zu ~75 px neben dem Zeiger.
 */
const MEASURING = { droppable: { strategy: MeasuringStrategy.WhileDragging, frequency: 100 } };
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
import { Archive, BowArrow, Check, ChevronRight, CircleHelp, LayoutGrid, Pencil, Plus, Shield, Table as TableIcon, Tag, User as UserIcon, X } from 'lucide-react';
import { MAX_BAG_SLOTS, MAX_BAG_NAME, MAX_PLAYER_INVENTORY_SIZE, ammoSlotIndex, bagAccepts } from '@tavern/shared';
import type { BagInfo } from './inventory/inventory-utils';
import { bagItemOf, isOnAmmoSlot } from './inventory/inventory-utils';
import { Dispatch, SetStateAction, useEffect, useMemo, useState, type ReactNode } from 'react';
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
  const equipped = !!item.equipSlot;
  const title = rarities?.find(r => r.id == recipe?.rarityId)?.name ?? "-";

  return (
      <div {...draggableProps} data-testid="inventory-item" data-item-name={item.name} data-quantity={item.quantity} data-for-sale={isForSale || undefined}
        data-equipped={equipped || undefined} className={`w-full h-full p-1 relative group ${dragClasses}`}>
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
        {/* Ausgerüstet: bleibt im Inventar sichtbar, zählt aber nicht zu dessen Grenze */}
        {equipped && <EquippedMark />}
    </div>
  );
}

function EquippedMark() {
  const { t } = useI18n();
  return (
    <>
      <span className="pointer-events-none absolute inset-1 rounded ring-2 ring-sky-600/80" />
      <span data-testid="equipped-badge" title={t('Equipped: does not count towards the inventory')}
        className="absolute left-1.5 top-4 rounded bg-sky-700/90 p-0.5 text-white">
        <Shield size={10} aria-label={t('Equipped')} />
      </span>
    </>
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
  /** `null`: Platz wählt das Backend. `bagId`: Beutel im Hauptinventar eines Spielers. */
  onAddClick: (slot: number | null, bagId?: string) => void;
  onSplitClick: (item: InventoryItem, inventoryName: string) => void;
  onMoveItem: (item: InventoryItem, newSlot: number, inventoryName: string, bagId?: string) => void;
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
  /** Hauptinventar eines Spielers: ein Abschnitt je Beutel statt eines Rasters. */
  bags?: GridBags;
  /** Ausrüstungsplätze im selben Drag-&-Drop-Bereich (Drop-IDs `equip:<platz>`), stehen unter dem Raster. */
  equipment?: GridEquipment;
}

export interface GridEquipment {
  /** Inhalt (Ausrüstungsplätze mit `useEquipDrop`-Zielen). */
  node: ReactNode;
  /** Item auf Platz `slot` ausrüsten. */
  onEquip: (item: InventoryItem, slot: string) => void;
}

export interface GridBags {
  list: { info: BagInfo; title: string }[];
  /** Gewicht statt Plätze (Grenzen in `unit`). */
  weight: boolean;
  unit?: string;
  /** Eigenen Namen setzen (`null` = Name aus den Einstellungen); fehlt = nicht umbenennbar. */
  onRename?: (bagId: string, name: string | null) => void;
  /** Gewicht eines Stapels (Stückgewicht × Menge) für die Tabellenansicht; fehlt = keine Spalte. `null` = ohne Wert. */
  weightOf?: (item: InventoryItem) => number | null;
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
export function InventoryGrid({ capacity, items: rawItems, onAddClick, onSplitClick, onMoveItem, onSendToPlayer, onSendToInventory, onDeleteItem, onChangeAmount, onEditItem, otherInventories, campaignPlayers, grimoire, hasDraggableItems, currentInventory = "default", inventoryType = "normal", ammo, bags, equipment}: InventoryGridProps) {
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

    if (overId.startsWith('bag:')) {
      const [, bagId, slotText] = overId.split(':');
      const slot = parseInt(slotText, 10);
      if (!isNaN(slot) && !(item.bagId === bagId && Number(item.slotNumber) === slot)) onMoveItem(item, slot, currentInventory, bagId);
      return;
    }

    if (overId.startsWith('equip:')) {
      // weitere Plätze derselben Art: `equip:<platz>#<n>`
      const slot = overId.slice('equip:'.length).split('#')[0];
      if (equipment && slot && item.equipSlot !== slot) equipment.onEquip(item, slot);
      return;
    }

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

      <DndContext sensors={sensors} collisionDetection={pointerFirst} measuring={MEASURING} onDragStart={handleDragStart} onDragEnd={handleDragEnd}
        // Abbruch (Esc, Fenstergröße): sonst blieben die Ablagefelder oben offen
        onDragCancel={() => setActiveItem(null)}>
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

          {bags ? (
            <BagSections bags={bags} items={items} grimoire={grimoire} activeItem={activeItem}
              cell={{ campaignPlayers, otherInventories, onSendToPlayer, onSendToInventory, onDeleteItem, onSplitClick, onChangeAmount, onEditItem,
                onModalOpen: setIsItemModalOpen, onDetailItem: setActiveDetailItem, currentInventory, rarities: grimoire.rarities, ammo, hasDraggableItems }}
              onAddClick={onAddClick} />
          ) : (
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
          )}
        </div>
        {!bags && <div className="space-y-4">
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
        </div>}

        {ammo && ammo.slots > 0 && (
          <AmmoBar
            ammo={ammo}
            grimoire={grimoire}
            hasDraggableItems={hasDraggableItems}
            onDetail={item => { setActiveDetailItem(item); setIsItemModalOpen(true); }}
            onChangeAmount={onChangeAmount}
            onDeleteItem={onDeleteItem}
            freeSlot={bags ? () => 0 : firstFreeSlot}
            // Beutel: Platz wählt das Backend (passender Beutel, erster freier Platz)
            onBackToInventory={(item, slot) => onMoveItem(item, bags ? -1 : slot, currentInventory)}
          />
        )}

        {equipment?.node}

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
  /** Beutel: eigene Drop-ID (`bag:<id>:<platz>`), gesperrt (nimmt das gezogene Item nicht), zu viel („zu viel“/„zu schwer“). */
  dropId?: string;
  dropDisabled?: boolean;
  overLabel?: string;
}

function GridCell({ index, item, onAddClick, onSplitClick, onSendToPlayer, onSendToInventory, onDeleteItem, onEditItem, campaignPlayers, otherInventories, onModalOpen, onDetailItem, onChangeAmount, currentInventory, recipe, rarities, hasDraggableItems, isTemporary = false, showFoodInfo=  false, ammo, dropId, dropDisabled = false, overLabel }: InventoryGridCellProps) {
  const { t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({
    id: dropId ?? index.toString(),
    disabled: isTemporary || dropDisabled
  });
  const over = overLabel ?? ((item as any)?.isOverweight ? t('too heavy') : undefined);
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
            ${over ? 'border-red-500/70 border-dashed' : ''}`}
            data-overweight={over ? 'true' : undefined}
            onClick={() => (!item && !isTemporary && onAddClick) && onAddClick(index)}>

            {item ? (
              <div className="relative z-0 w-full h-full">
                {hasDraggableItems
                  ? <DraggableItem item={item} recipe={recipe} rarities={rarities} showFoodInfo={showFoodInfo} />
                  : <NonDraggableItem item={item} recipe={recipe} rarities={rarities} showFoodInfo={showFoodInfo} />
                }
              </div> ) :
              (!isTemporary && onAddClick != null && <Plus size={16} className="text-muted-foreground" />)}

                {over && (
                  <span className="absolute bottom-0 inset-x-0 z-[60] bg-red-700/85 text-xs leading-tight text-white text-center pointer-events-none" title={t('Too much: beyond the limit, counts as temporary')}>
                    {over}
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

        {item && <ItemMenuContent item={item} isTemporary={isTemporary} onSplitClick={onSplitClick} onSendToPlayer={onSendToPlayer} onSendToInventory={onSendToInventory}
          onDeleteItem={onDeleteItem} onChangeAmount={onChangeAmount} onEditItem={onEditItem} campaignPlayers={campaignPlayers} otherInventories={otherInventories}
          currentInventory={currentInventory} onModalOpen={onModalOpen} onDetailItem={onDetailItem} ammo={ammo} />}
      </ContextMenu>
    </>
  );
}

type ItemMenuProps = Pick<InventoryGridCellProps, 'onSplitClick' | 'onSendToPlayer' | 'onSendToInventory' | 'onDeleteItem' | 'onChangeAmount' | 'onEditItem'
  | 'campaignPlayers' | 'otherInventories' | 'currentInventory' | 'onModalOpen' | 'onDetailItem' | 'ammo'> & { item: InventoryItem; isTemporary?: boolean };

/** Kontextmenü eines Items (Raster und Tabellenansicht der Beutel). */
function ItemMenuContent({ item, isTemporary = false, onSplitClick, onSendToPlayer, onSendToInventory, onDeleteItem, onChangeAmount, onEditItem, campaignPlayers, otherInventories, currentInventory, onModalOpen, onDetailItem, ammo }: ItemMenuProps) {
  const { t } = useI18n();
  return (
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
  );
}

// --- Beutel (Hauptinventar eines Spielers) ---

type CellProps = Omit<InventoryGridCellProps, 'index' | 'item' | 'onAddClick' | 'recipe' | 'dropId' | 'dropDisabled' | 'overLabel' | 'isTemporary' | 'showFoodInfo'>;

/** Spalten des Beutel-Rasters je Fensterbreite (wie `grid-cols-4 sm:grid-cols-6 md:grid-cols-8`). */
function useGridColumns(): number {
  const read = () => (typeof window === 'undefined' ? 8 : window.innerWidth >= 768 ? 8 : window.innerWidth >= 640 ? 6 : 4);
  const [cols, setCols] = useState(read);
  useEffect(() => {
    const onResize = () => setCols(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return cols;
}

/**
 * Angezeigte Plätze eines Beutels (Vorgabe des Users): mindestens zwei Reihen, liegt ein Item weiter hinten,
 * bis zu diesem plus höchstens 5 freie Plätze – nie mehr, als der Beutel hat (`MAX_BAG_SLOTS` ohne eigene Größe).
 */
function bagCells(info: BagInfo, weight: boolean, extent: number, cols: number): number {
  // Ausgerüstete Items zählen nicht, belegen aber je einen Platz
  const room = !weight && info.size !== null ? info.size + (info.equipped ?? 0)
    : !weight && info.free !== null ? info.used + info.free
    : MAX_BAG_SLOTS;
  return Math.min(MAX_BAG_SLOTS, Math.max(Math.min(room, Math.max(2 * cols, extent + 5)), extent, 1));
}

/** Grenze eines Beutels als Text: „3 / 5“, „unbegrenzt“, „pauschal 1“. */
function useBagLimit() {
  const { t } = useI18n();
  return (info: BagInfo, weight: boolean, unit?: string) => {
    const fmt = (n: number) => (weight ? `${n.toLocaleString()} ${unit ?? ''}`.trim() : n.toLocaleString());
    const own = info.size !== null ? `${weight ? info.used.toLocaleString() : info.used} / ${fmt(info.size)}` : null;
    if (info.count === 'flat') return [own, t('counts as {{n}}', { n: fmt(info.flat) })].filter(Boolean).join(' · ');
    if (info.count === 'no') return own ?? t('unlimited');
    return own ?? (weight ? fmt(info.used) : t('{{n}} used', { n: info.used }));
  };
}

function BagSections({ bags, items, grimoire, activeItem, cell, onAddClick }: {
  bags: GridBags;
  items: InventoryItem[];
  grimoire: Grimoire;
  activeItem: InventoryItem | null;
  cell: CellProps;
  onAddClick: (slot: number | null, bagId?: string) => void;
}) {
  const { t } = useI18n();
  const limit = useBagLimit();
  const cols = useGridColumns();
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  // Vorgabe des Users: Beutel sind anfangs zu, Raster ist Standard; beides wird nicht gespeichert
  const [openBags, setOpenBags] = useState<Set<string>>(() => new Set());
  const [tableBags, setTableBags] = useState<Set<string>>(() => new Set());
  const flip = (set: Dispatch<SetStateAction<Set<string>>>, id: string) => set(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const recipeOf = (item: InventoryItem | null | undefined) => (item ? grimoire.recipes.find(r => r.id === item.recipeId) : undefined);
  const firstId = bags.list[0]?.info.id;
  const placed = items.filter(it => !isOnAmmoSlot(it) && !it.isCurrentBackpack && Number(it.slotNumber) >= 0);
  const activeInfo = activeItem ? bagItemOf(activeItem, recipeOf(activeItem)) : null;
  const overText = bags.weight ? t('too heavy') : t('too much');

  return (
    <div className="space-y-4" data-testid="inventory-bags">
      {bags.list.map(({ info, title }) => {
        const own = placed.filter(it => (it.bagId && bags.list.some(b => b.info.id === it.bagId) ? it.bagId : firstId) === info.id);
        const extent = own.reduce((max, it) => Math.max(max, Number(it.slotNumber) + 1), 0);
        const cells = bagCells(info, bags.weight, extent, cols);
        const takes = !activeInfo || bagAccepts(info, activeInfo);
        const name = info.ownName || title;
        const isOpen = openBags.has(info.id);
        const asTable = tableBags.has(info.id);
        return (
          <section key={info.id} data-testid={`inventory-bag-${info.id}`} data-open={isOpen || undefined}
            className={`rounded-lg border border-input/60 p-2 transition-opacity ${takes ? '' : 'opacity-40'}`}>
            <header className={`flex flex-wrap items-center gap-2 text-xs ${isOpen ? 'mb-2' : ''}`}>
              {editing?.id === info.id ? (
                <form className="flex items-center gap-1" onSubmit={e => { e.preventDefault(); bags.onRename?.(info.id, editing.name.trim() || null); setEditing(null); }}>
                  <input autoFocus maxLength={MAX_BAG_NAME} value={editing.name} placeholder={title} data-testid="bag-name-input"
                    onChange={e => setEditing({ id: info.id, name: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Escape') setEditing(null); }}
                    className="h-7 rounded border border-input bg-background px-2 text-xs" />
                  <button type="submit" className="p-1 hover:text-primary" aria-label={t('Save')}><Check size={14} /></button>
                  <button type="button" className="p-1 hover:text-primary" aria-label={t('Cancel')} onClick={() => setEditing(null)}><X size={14} /></button>
                </form>
              ) : (
                <>
                  <button type="button" data-testid={`bag-toggle-${info.id}`} aria-expanded={isOpen}
                    className="flex items-center gap-1 hover:text-primary" onClick={() => flip(setOpenBags, info.id)}
                    title={isOpen ? t('Collapse bag') : t('Expand bag')}>
                    <ChevronRight size={14} className={`transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                    <h4 className="font-bold uppercase tracking-wider" title={info.ownName ? title : undefined}>{name}</h4>
                  </button>
                  {bags.onRename && (
                    <button type="button" className="p-0.5 opacity-60 hover:opacity-100" data-testid={`bag-rename-${info.id}`}
                      title={t('Rename bag')} aria-label={t('Rename bag')} onClick={() => setEditing({ id: info.id, name: info.ownName ?? '' })}>
                      <Pencil size={12} />
                    </button>
                  )}
                </>
              )}
              <span className="ml-auto font-mono opacity-80" data-testid={`bag-limit-${info.id}`}>{limit(info, bags.weight, bags.unit)}</span>
              {isOpen && (
                <button type="button" data-testid={`bag-view-${info.id}`} data-view={asTable ? 'table' : 'grid'}
                  className="p-0.5 opacity-60 hover:opacity-100" onClick={() => flip(setTableBags, info.id)}
                  title={asTable ? t('Grid view') : t('Table view')} aria-label={asTable ? t('Grid view') : t('Table view')}>
                  {asTable ? <LayoutGrid size={14} /> : <TableIcon size={14} />}
                </button>
              )}
            </header>
            {isOpen && (asTable ? (
              <BagTable items={own} recipeOf={recipeOf} rarities={grimoire.rarities} cell={cell} overText={overText}
                weightOf={bags.weightOf} unit={bags.unit} />
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
                {Array.from({ length: cells }).map((_, slot) => {
                  const item = own.find(it => Number(it.slotNumber) === slot) ?? null;
                  return (
                    <GridCell key={slot} index={slot} item={item} recipe={recipeOf(item)} {...cell}
                      dropId={`bag:${info.id}:${slot}`} dropDisabled={!takes}
                      overLabel={item?.isTemporary ? overText : undefined}
                      onAddClick={s => onAddClick(s, info.id)} />
                  );
                })}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

/** Tabellenansicht eines Beutels: nur zum Ansehen, Aktionen über das Kontextmenü (Vorgabe des Users). */
function BagTable({ items, recipeOf, rarities, cell, overText, weightOf, unit }: {
  items: InventoryItem[];
  recipeOf: (item: InventoryItem) => Recipe | undefined;
  rarities: Rarity[];
  cell: CellProps;
  overText: string;
  weightOf?: (item: InventoryItem) => number | null;
  unit?: string;
}) {
  const { t } = useI18n();
  const rows = [...items].sort((a, b) => Number(a.slotNumber) - Number(b.slotNumber));
  if (rows.length === 0) return <p className="px-1 py-2 text-xs opacity-70" data-testid="bag-table-empty">{t('Bag is empty')}</p>;
  return (
    <table className="w-full text-xs" data-testid="bag-table">
      <thead>
        <tr className="text-left opacity-70 border-b border-input/60">
          <th className="w-9 py-1" aria-label={t('Image')} />
          <th className="py-1 font-semibold">{t('Name')}</th>
          <th className="py-1 font-semibold text-right">{t('Quantity')}</th>
          <th className="py-1 pl-3 font-semibold">{t('Rarity')}</th>
          {weightOf && <th className="py-1 font-semibold text-right">{t('Weight')}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map(item => {
          const rarity = rarities?.find(r => r.id == recipeOf(item)?.rarityId);
          const weight = weightOf?.(item) ?? null;
          const over = item.isTemporary ? overText : (item as any).isOverweight ? t('too heavy') : undefined;
          return (
            <ContextMenu key={item.id}>
              <ContextMenuTrigger asChild>
                <tr data-testid="bag-table-row" data-item-name={item.name} data-quantity={item.quantity} data-overweight={over ? 'true' : undefined}
                  className={`border-b border-input/30 last:border-0 hover:bg-primary/5 cursor-context-menu ${over ? 'bg-red-500/10' : ''}`}>
                  <td className="py-1 pr-1">
                    {item.image
                      ? <img onError={handleImageError} src={thumbnailUrl(item.image)} alt="" draggable={false} className="w-7 h-7 object-contain rounded" />
                      : <CircleHelp size={16} className="m-auto text-primary/40" />}
                  </td>
                  <td className="py-1">
                    <span className="font-medium">{item.name}</span>
                    {item.equipSlot && (
                      <span data-testid="equipped-badge" title={t('Equipped: does not count towards the inventory')}
                        className="ml-2 inline-flex items-center gap-1 rounded bg-sky-700/90 px-1 text-white">
                        <Shield size={10} />{t('Equipped')}
                      </span>
                    )}
                    {over &&<span className="ml-2 rounded bg-red-700/85 px-1 text-white">{over}</span>}
                  </td>
                  <td className="py-1 text-right font-mono">{item.quantity}</td>
                  <td className="py-1 pl-3">
                    {rarity ? <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ backgroundColor: rarity.color }} />{rarity.name}</span> : '–'}
                  </td>
                  {weightOf && <td className="py-1 text-right font-mono">{weight === null ? '–' : `${weight.toLocaleString()} ${unit ?? ''}`.trim()}</td>}
                </tr>
              </ContextMenuTrigger>
              <ItemMenuContent item={item} isTemporary={false} {...cell} />
            </ContextMenu>
          );
        })}
      </tbody>
    </table>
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
