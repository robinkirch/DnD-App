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
    /** Abzeichen im Titel: freiwilliger Schritt bzw. empfohlener erster Schritt. */
    badge?: 'optional' | 'recommended';
}

export const TOURS: Record<TourId, TourStepDef[]> = {
    dashboard: [
        { anchor: 'header-help', title: 'Help & tour', description: 'Start the tour for the current page at any time with this button.' },
        { anchor: 'campaign-list', title: 'Your campaigns', description: 'All campaigns you play in or run as DM. Click a table to open the campaign.', side: 'top' },
        { anchor: 'create-campaign', title: 'Create a campaign', description: 'Create a new campaign, link a grimoire and invite your players.', dmOnly: true },
        { anchor: 'grimoires-tab', title: 'Grimoires', description: 'Grimoires are your recipe books with categories and rarities. A grimoire can be used by several campaigns.', dmOnly: true },
        { anchor: 'templates-tab', title: 'Game templates', description: 'Game templates describe the character sheet of a system. Use the built-in ones or build your own step by step.', dmOnly: true },
        { anchor: 'header-profile', title: 'Profile', description: 'Change avatar, username and password. You can set a character name and image for each campaign.' },
        { anchor: 'header-changelog', title: "What's new", description: 'Shows the changes since your last visit. A dot means there is something new.' },
        { anchor: 'header-language', title: 'Language', description: 'Switch between German and English.' },
        { anchor: 'header-theme', title: 'Appearance', description: 'Switch the start page and campaigns between light and dark. By default it follows your device.' },
    ],
    campaign: [
        { anchor: 'campaign-title', title: 'Your campaign', description: 'Name and description of the campaign. The top bar shows your character name and image for this campaign.', side: 'bottom' },
        { anchor: 'campaign-settings', title: 'Campaign settings', description: 'Players, permissions, game template, inventory, calendar, weather and what players may see – including which sections each player sees.', dmOnly: true },
        { anchor: 'campaign-tracker', title: 'Campaign tracker', description: 'In-game date, time of day, weather and region. The DM (or players with permission) advance the time here.', side: 'bottom' },
        { anchor: 'campaign-design', title: 'Design of the campaign', description: 'Choose how the campaign looks for you: the tavern or one of the twelve classes.', side: 'bottom' },
        { anchor: 'tab-recipes', title: 'Grimoire', description: 'Recipes of this campaign. Search by name, ingredient or category. What you see depends on your permissions.' },
        { anchor: 'tab-character', title: 'Character', description: 'Everything about your character: sheet, inventory (with group inventories) and workbench. Each part starts its own tour the first time.' },
        { anchor: 'tab-world', title: 'Quests & maps', description: 'Questboards per town and the maps of the campaign. Quests can be marked on a map; the DM can show a map to everyone and you see who is looking at which map.' },
        { anchor: 'tab-bestiary', title: 'Bestiary', description: 'Monsters and NPCs with hit points, resistances and notes.' },
        { anchor: 'tab-notes', title: 'Books & notes', description: 'Shared notes, letters and books with tags, location and image.' },
        { anchor: 'tab-log', title: 'Chronicle', description: 'Sessions with automatic action logs and session notes, shared documents the whole group writes in at the same time, and your private note.' },
    ],
    inventory: [
        { anchor: 'character-subject', title: 'Player or group', description: 'Choose a player or the group inventories. The choice applies to sheet and inventory.', dmOnly: true, side: 'bottom' },
        { anchor: 'inventory-tabs', title: 'Inventories', description: 'Switch between your inventory and the group inventories.', side: 'bottom' },
        { anchor: 'inventory-backpack', title: 'Backpack', description: 'Your backpack adds slots or carrying capacity. Switch backpacks with the small arrow.' },
        { anchor: 'inventory-capacity', title: 'Slots', description: 'Used and available slots. Items beyond the capacity become temporary.' },
        { anchor: 'inventory-money', title: 'Money', description: 'Gold, silver and copper. Changes are saved automatically.' },
        { anchor: 'inventory-food', title: 'Food', description: 'Your food supply. 30 points are one long rest.' },
        { anchor: 'inventory-grid', title: 'Your items', description: 'Drag items to move, stack or swap them (on touch devices: press and hold). Click an empty slot to add an item.', side: 'top' },
        { anchor: 'inventory-grid', title: 'Item menu', description: 'Right-click (or long press) an item to edit, split, send or delete it. Items lie in bags; drag them between bags, the pencil renames a bag. Red = too much. Gold frame = quest item, green frame with tag = for sale.', side: 'top' },
        { anchor: 'crafting-tab', title: 'Workbench', description: 'Shows recipes you have ingredients for and lets you craft them.' },
        { anchor: 'equipment-panel', title: 'Equipment', description: 'Equip items on the slots of the game template. Armor, shields and rings change your values on the character sheet.', side: 'top' },
    ],
    character: [
        { anchor: 'character-sections', title: 'Sheet, inventory, workbench', description: 'Your character in three parts. The app remembers the last one you opened.', side: 'bottom' },
        { anchor: 'character-toolbar', title: 'Character sheet', description: 'The sheet comes from the game template of the campaign. Changes are saved automatically.', side: 'bottom' },
        { anchor: 'character-edit', title: 'Edit values', description: 'Switches the sheet to edit mode: enter attributes, skills, notes and more.' },
        { anchor: 'character-roll-options', title: 'Rolling', description: 'Click a value, skill or trait to roll. Choose advantage/disadvantage and an optional target number here. The server rolls.', side: 'bottom' },
        { anchor: 'character-sheet', title: 'Your values', description: 'Underlined values are changed by equipment or bonuses – hover to see how they are made up.', side: 'top' },
        { anchor: 'sheet-progress', title: 'Progression', description: 'XP and level. When the threshold is reached, "Advance" guides you through all steps.' },
        { anchor: 'sheet-equipment', title: 'Equipment', description: 'Equip items from your main inventory. Their modifiers apply automatically, actions like attacks can be rolled here.' },
        { anchor: 'character-bonuses', title: 'Other bonuses', description: 'For everything the automation does not know: spells, conditions, house rules – with reason and duration.' },
        { anchor: 'character-award', title: 'Award progress', description: 'Give XP or milestones to the group or single players. Everything is logged.', dmOnly: true },
        { anchor: 'character-rolls', title: 'Recent rolls', description: 'The latest rolls of the group. Hidden rolls are only visible to the roller and the DM.', side: 'top' },
    ],
    templateBuilder: [
        { anchor: 'builder-steps', title: 'Twelve steps', description: 'The steps are the same for every system. Skip what your system does not need. A red number shows errors in a step.', side: 'right' },
        { anchor: 'builder-main', title: 'Edit', description: 'Each step edits one part of the template: values, formulas, checks, lists, resources, slots, progression and layout.', side: 'top' },
        { anchor: 'builder-test', title: 'Test character', description: 'Sample values 1–12 to try out your formulas. You can change them; nothing is saved.', side: 'left' },
        { anchor: 'builder-issues', title: 'Check', description: 'Errors and warnings of the template. Click an entry to jump to its step.', side: 'left' },
        { anchor: 'builder-preview', title: 'Preview', description: 'Shows the character sheet on desktop and phone with the sample values.' },
        { anchor: 'builder-actions', title: 'Save & publish', description: 'Save the draft at any time. Publishing creates a new version; campaigns keep their version and see an update hint.', side: 'bottom' },
    ],
    map: [
        { anchor: 'map-list', title: 'Maps', description: 'Opens all maps of the campaign, sorted into one folder per questboard. Click a map to open it. The small pictures show who is looking at which map.', side: 'bottom' },
        { anchor: 'map-list', title: 'Add a map', description: 'At the bottom of this list you upload an image as a new map. Afterwards the map editor opens, where you can set scale, grid and walls.', dmOnly: true },
        { anchor: 'map-combat', title: 'Start combat', description: 'Choose figures on the map, give each a side and roll for initiative. Then the order, the round and the turn are shown to everyone.', dmOnly: true, side: 'bottom', badge: 'optional' },
        { anchor: 'map-dm-tools', title: 'Guide the players', description: 'Take along all players who have a map open, lock the map while you prepare it, or hide it completely. "Player view" opens a tab that shows what your group sees. Under "…" you find edit, map editor, stamps for players and delete.', dmOnly: true, side: 'bottom' },
        { anchor: 'map-canvas', title: 'The map', description: 'Zoom with the mouse wheel or two fingers, drag to move. Click a marker to see or change its details.', side: 'top' },
        { anchor: 'map-figures', title: 'Figures', description: 'Monsters, players and symbols for the map: drag them onto the map, also during a fight. You then choose whether a new figure fights. In the collection you create monsters or paste a stat block. Players never see values.', dmOnly: true, side: 'right' },
        { anchor: 'map-stamps', title: 'Symbols', description: 'Drag a symbol onto the map to mark a place. The DM decides which symbols players may use.', side: 'right' },
        { anchor: 'map-draw', title: 'Drawing', description: 'Draw on the map with the pen, the eraser next to it removes whole strokes. Everyone sees the drawings.', side: 'right', badge: 'optional' },
        { anchor: 'map-shapes', title: 'Areas', description: 'Cone, circle, triangle and line mark areas of effect. While dragging you see length and width (with a scale from the map editor).', side: 'right', badge: 'optional' },
        { anchor: 'map-fog', title: 'Fog of war', description: 'Choose who reveals the map: you paint with the brushes, or the players explore with their tokens and walls block the view. You can switch at any time; what is already painted stays.', dmOnly: true, side: 'right', badge: 'optional' },
        { anchor: 'map-light', title: 'Light', description: 'Paint areas dark or bright again, everything not painted is bright. In the dark, tokens see with darkvision in gray, or in the warm light of a light source you place. Works together with the fog.', dmOnly: true, side: 'right', badge: 'optional' },
        { anchor: 'map-sound', title: 'Soundboard', description: 'Upload sounds, play them for everyone or drag them onto the map as a sound source. Players see sound waves and hear them by distance.', dmOnly: true, side: 'right', badge: 'optional' },
        { anchor: 'map-quests', title: 'Quests on the map', description: 'Quests of the linked questboards. Drag a quest onto the map to mark where it takes place.', side: 'left', badge: 'optional' },
        { anchor: 'map-open-tab', title: 'Map table', description: 'Opens the map in its own tab on the drawn table – with character sheet, books and sound.' },
    ],
    mapEditor: [
        { anchor: 'editor-help', title: 'Map editor', description: 'Here you prepare the map for play. Everything except the scale is optional – use only what you need. This button starts the tour again.', side: 'bottom' },
        { anchor: 'editor-scale', title: 'Scale', description: 'Start here: drag a known distance on the map (e.g. a door or a scale bar) and enter its length, or enter the width of the whole map. Lengths and the grid need it.', side: 'left', badge: 'recommended' },
        { anchor: 'editor-grid', title: 'Grid', description: 'Shows squares to everyone. Set the square size or the squares across the map, then shift it onto the grid of the image.', side: 'left', badge: 'optional' },
        { anchor: 'editor-wall-tools', title: 'Walls', description: 'Draw walls as a polyline (double-click or Enter ends it), as a curve or as a whole room. Players never see them, but they block the view when the tokens explore.', side: 'right', badge: 'optional' },
        { anchor: 'editor-wall-kinds', title: 'Wall, low wall, door, window', description: 'Choose what you draw (keys 1–4). Doors and windows placed on a wall cut it open automatically.', side: 'right', badge: 'optional' },
        { anchor: 'editor-snap-tools', title: 'Snapping', description: 'The magnet joins wall ends (hold Alt to turn it off for a moment), the grid button snaps to the squares. Shift keeps 15° steps.', side: 'right', badge: 'optional' },
        { anchor: 'editor-selection', title: 'Change walls', description: 'With the arrow (V) you select walls: move ends, bend them, set height, door state or secret door, and who may peek through a window or over a low wall. Shift adds to the selection.', side: 'left', badge: 'optional' },
        { anchor: 'editor-canvas', title: 'Moving around', description: 'Zoom with the mouse wheel, move with the hand (H) or by holding the space bar. Ctrl+Z / Ctrl+Y undo and redo.', side: 'top' },
        { anchor: 'editor-save', title: 'Save', description: 'Nothing is saved until you click here. Players then see scale and grid.', side: 'bottom' },
    ],
};
