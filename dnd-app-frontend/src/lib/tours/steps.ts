import type { TourId } from '@tavern/shared';
import type { Side } from 'driver.js';
import type { TranslationKey } from '@/context/i18n-context';

/**
 * Schritte der Einführungs-Touren. Elemente werden über `data-tour="<anchor>"` gefunden
 * (nie über CSS-Klassen). Fehlt ein Element (z. B. kein Grimoire, andere Rolle), wird der Schritt übersprungen.
 * Texte: Schlüssel aus den Locale-Dateien (beide Sprachen pflegen).
 */
export interface TourStepDef {
    anchor: string;
    title: TranslationKey;
    description: TranslationKey;
    /** Nur für den DM der Kampagne bzw. Accounts mit Rolle `dm` (Startseite). */
    dmOnly?: boolean;
    side?: Side;
}

export const TOURS: Record<TourId, TourStepDef[]> = {
    dashboard: [
        { anchor: 'header-help', title: 'Help & tour', description: 'Start the tour for the current page at any time with this button.' },
        { anchor: 'campaign-list', title: 'Your campaigns', description: 'All campaigns you play in or run as DM. Click a card to open the campaign.', side: 'top' },
        { anchor: 'create-campaign', title: 'Create a campaign', description: 'Create a new campaign, link a grimoire and invite your players.', dmOnly: true },
        { anchor: 'grimoires-tab', title: 'Grimoires', description: 'Grimoires are your recipe books with categories and rarities. A grimoire can be used by several campaigns.', dmOnly: true },
        { anchor: 'header-profile', title: 'Profile', description: 'Change avatar, username and password. You can set a character name and image for each campaign.' },
        { anchor: 'header-changelog', title: "What's new", description: 'Shows the changes since your last visit. A dot means there is something new.' },
        { anchor: 'header-language', title: 'Language', description: 'Switch between German and English.' },
    ],
    campaign: [
        { anchor: 'campaign-title', title: 'Your campaign', description: 'Name and description of the campaign. The top bar shows your character name and image for this campaign.', side: 'bottom' },
        { anchor: 'campaign-settings', title: 'Campaign settings', description: 'Players, permissions, inventory, calendar, weather and what players may see.', dmOnly: true },
        { anchor: 'campaign-tracker', title: 'Campaign tracker', description: 'In-game date, time of day, weather and region. The DM (or players with permission) advance the time here.', side: 'bottom' },
        { anchor: 'tab-recipes', title: 'Grimoire', description: 'Recipes of this campaign. Search by name, ingredient or category. What you see depends on your permissions.' },
        { anchor: 'tab-bestiary', title: 'Bestiary', description: 'Monsters and NPCs with hit points, resistances and notes.' },
        { anchor: 'tab-notes', title: 'Books & notes', description: 'Shared notes, letters and books with tags, location and image.' },
        { anchor: 'tab-quest', title: 'Questboards', description: 'Quest boards per town. Every member can add and update quests.' },
        { anchor: 'tab-log', title: 'Campaign log', description: 'Sessions with automatic action logs and session notes.' },
        { anchor: 'tab-inventories', title: 'Inventories', description: 'Your inventory, group inventories and crafting. Opening it for the first time starts its own tour.' },
    ],
    inventory: [
        { anchor: 'inventory-tabs', title: 'Inventories', description: 'Switch between your inventory, group inventories and crafting.', side: 'bottom' },
        { anchor: 'inventory-backpack', title: 'Backpack', description: 'Your backpack adds slots. Switch backpacks with the small arrow.' },
        { anchor: 'inventory-capacity', title: 'Slots', description: 'Used and available slots. Items beyond the capacity become temporary.' },
        { anchor: 'inventory-money', title: 'Money', description: 'Gold, silver and copper. Changes are saved automatically.' },
        { anchor: 'inventory-food', title: 'Food', description: 'Your food supply. 30 points are one long rest.' },
        { anchor: 'inventory-grid', title: 'Your items', description: 'Drag items to move, stack or swap them (on touch devices: press and hold). Click an empty slot to add an item.', side: 'top' },
        { anchor: 'inventory-grid', title: 'Item menu', description: 'Right-click (or long press) an item to edit, split, send or delete it. Food and keys share one slot each. Gold frame = quest item, green frame with tag = for sale.', side: 'top' },
        { anchor: 'crafting-tab', title: 'Crafting', description: 'Shows recipes you have ingredients for and lets you craft them.' },
    ],
};
