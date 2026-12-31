import type { BagDef, PlayerBagSettings } from './bags';
import type { LogPart, ResolvedRef } from './refs';
import type { TabSettings } from './tabs';
import type { CampaignDesign } from './designs';
import type { GrimoireColor, GrimoireSymbol } from './grimoireLook';
import type { AmmoSettings, DbLogLevel, RecoveryMethod, UserRole } from './constants';
import type { EquipSlotSettings } from './templates/equipSlots';

export interface User {
  username: string;
  role: UserRole;
  avatar?: string | null;
  /** Nur für den eigenen Account: Passwort-Wiederherstellung. */
  recovery?: { method: RecoveryMethod; email: string | null; pendingEmail: string | null };
  /** Nur in Spielerlisten einer Kampagne: Charaktername und -bild (signierte URL) dieser Kampagne. */
  characterName?: string | null;
  characterImage?: string | null;
  /** Nur in Spielerlisten einer Kampagne: gewähltes Design der Kampagnenseiten. */
  design?: CampaignDesign;
  /** Nur in Spielerlisten einer Kampagne: selbst gewählte Würfelfarbe (#rrggbb), null = automatisch. */
  diceColor?: string | null;
  characterData: Record<string, {
    campaignName: string;
    characterName: string;
    /** Signierte URL, Data-URI (neu gewählt) oder null. */
    characterImage?: string | null;
    /** Selbst gewählte Würfelfarbe (#rrggbb), null = automatisch. */
    diceColor?: string | null;
  }>;
}

export interface UserDTO {
  oldUsername: string;
  newUsername: string;
  avatar?: string | null;
  oldPassword: string; // for verification
  newPassword?: string | null;
  characterData: Record<string, {
    campaignName: string;
    characterName: string;
    /** Signierte URL, Data-URI (neu gewählt) oder null. */
    characterImage?: string | null;
    /** Selbst gewählte Würfelfarbe (#rrggbb), null = automatisch. */
    diceColor?: string | null;
  }>;
}

// A Grimoire is now just a pointer to a data source.
// The name and description will be fetched from that source.
export interface Grimoire {
  id: string;
  creatorUsername: string;
  name: string;
  description: string;
  /** Einbandfarbe und Symbol im Regal, null = nicht gewählt (siehe grimoireLook()). */
  color?: GrimoireColor | null;
  symbol?: GrimoireSymbol | null;
  /** Nur für den Ersteller (GET /grimoires/:id). */
  connectionString?: string;
  categories: Category[];
  rarities: Rarity[];
  recipes: Recipe[];
}

export interface Monster {
    id: string;
    name: string;
    image: string | null;
    behavior: 'aggressive' | 'neutral' | 'friendly';
    hitPoints: number | null;
    description: string;
    location: string | undefined;
    isNPC: boolean;
    resistances: number[];
    immunities: number[];
    vulnerabilities: number[];
    creatorUsername: string;
    /** Anzeigename: Charaktername, sonst Username (setzt der Server). */
    creatorName?: string;
    /** Aufgelöste Verweise im Text (Markdown), Schlüssel `<typ>:<id>`. */
    refs?: Record<string, ResolvedRef>;
}

export interface Note {
    id: string;
    title: string;
    content: string;
    image: string | null;
    location: string;
    tags: string[];
    creatorUsername: string;
    /** Anzeigename: Charaktername, sonst Username (setzt der Server). */
    creatorName?: string;
    /** Verborgen: nur der DM sieht sie (setzt nur der DM). */
    hidden?: boolean;
    /** Aufgelöste Verweise im Text (Markdown), Schlüssel `<typ>:<id>`. */
    refs?: Record<string, ResolvedRef>;
}

export interface InventoryItem {
    id: string;
    /** Verknüpftes Grimoire-Rezept (null/fehlt = freies Item). */
    recipeId?: string | null;
    name: string;
    description: string | null;
    quantity: string;
    value: string | null;
    isCustom: boolean;
    inventoryName: string | null;
    slotNumber: number | null;
    /** Beutel im Hauptinventar eines Spielers (siehe bags.ts); null in Gruppeninventaren. */
    bagId?: string | null;
    /** Ausrüstungsplatz, auf dem das Item liegt (nur Hauptinventar); zählt dann nicht zur Grenze des Inventars. */
    equipSlot?: string | null;
    isLocked: boolean;
    isTemporary: boolean;
    image: string | null;
    isBackpack: boolean;
    isCurrentBackpack: boolean;
    isFood: boolean;
    metadata: string | null;
    customMetadata?: string | null;
    /** Vom Client aus den Metadaten abgeleitet. */
    foodValue?: string | number | null;
    isQuestItem?: boolean;
    /** Ware: Item wird zum Verkauf angeboten (Metadaten `isForSale`). */
    isForSale?: boolean;
}

export type PermissionLevel = 'full' | 'partial' | 'none';

/**
 * Rechte eines Spielers in einer Kampagne (der DM hat immer alle Rechte und taucht hier nicht auf).
 * - `categories`: Stufe je Kategorie (fehlt = `full`)
 * - `recipes`: Ausnahmen je Rezept, haben Vorrang vor der Kategorie
 * - `canEditTracking`: darf Datum, Tageszeit, Wetter und Region weiterschalten
 * - `canEditBestiary`: darf auch fremde Bestiarium-Einträge ändern und löschen
 */
export interface PlayerPermissions {
    categories: Record<string, PermissionLevel>;
    recipes: Record<string, PermissionLevel>;
    canEditTracking: boolean;
    canEditBestiary: boolean;
}

export interface PredefinedWeatherCondition {
    id: string;
    name: string;
}

export interface RegionWeatherCondition {
    conditionId: string; // Links to PredefinedWeatherCondition
    probability: number; // Percentage
}

export interface WeatherRegion {
    id: string;
    name: string;
    conditions: RegionWeatherCondition[];
}

export type TimeOfDay = 'morning' | 'noon' | 'evening' | 'night';


export interface Campaign {
  id: string;
  name: string;
  description: string;
  creatorUsername: string;
  /** DM der Kampagne (aktuell = creatorUsername). DM-Prüfungen über isCampaignDm(). */
  dmUsername?: string;
  invitedUsernames: User[];
  image: string | null;
  grimoireId: string | null; // This links to a Grimoire (data source)
  sessionNotes?: string | null;
  sessionNotesDate?: string | null;
  bestiary: Monster[];
  notes: Note[];
  /** @deprecated Wurde nie gespeichert – Inventargröße pro Spieler steht in `inventorySettings.playerSizes`. */
  userInventories?: Record<string, { maxSize?: number | null }>;
  
  // New properties for advanced settings
  inventorySettings: {
    type: 'free' | 'limited';
    defaultSize?: number;
    additionalInventories: {
      name: string;
      size: number;
      items?: InventoryItem[];
      type?: "player" | "group";
    }[];
    /** Munitionsbereich (z. B. „Köcher“), siehe `AmmoSettings`. */
    ammo?: AmmoSettings;
    /** Inventargröße pro Spieler (Key = Username), überschreibt `defaultSize` im Modus "limited". */
    playerSizes?: Record<string, number>;
    /** Gewichtsmodus (Vorlage `inventory.mode = 'weight'`): Standard-Tragegewicht je Spieler (Einheit der Vorlage). Fehlt = unbegrenzt. */
    weightDefault?: number;
    /** Gewichtsmodus: Tragegewicht pro Spieler (Key = Username), überschreibt `weightDefault`. */
    playerWeights?: Record<string, number>;
    /** Dürfen Spieler einen Rucksack anlegen? Nur `false` schaltet es ab. */
    backpack?: boolean;
    /** Beutel im Hauptinventar (Standard für alle Spieler), fehlt = `DEFAULT_BAGS`. */
    bags?: BagDef[];
    /** Abweichungen je Spieler (Key = Username). */
    playerBags?: Record<string, PlayerBagSettings>;
    /** Ausrüstungsplätze: erlaubte Kategorien/Items je Platz, ersetzt für eingetragene Plätze den Standard der Vorlage. */
    equipSlots?: EquipSlotSettings;
  };
   userPermissions: {
    [username: string]: PlayerPermissions;
  };

  // Time and Weather Tracking
  calendarSettings: {
    daysPerMonth: number;
    monthsPerYear: number;
    yearName: string;
  };
  weatherSettings: {
    predefinedConditions: PredefinedWeatherCondition[];
    regions: WeatherRegion[];
  };
  tracking: {
    currentDate: {
        day: number;
        month: number;
        year: number;
    };
    currentTimeOfDay: TimeOfDay;
    currentRegionId: string | null;
    currentWeather: string | null; // Name of the current weather condition
    visibility: {
        showDate: boolean;
        showTimeOfDay: boolean;
        showWeather: boolean;
        showRegion: boolean;
    }
  };
  /** Sichtbarkeit der Reiter für Spieler (der DM sieht immer alle), siehe tabs.ts. */
  tabSettings?: TabSettings;
}

export interface CreateCampaign {
  id: string;
  name: string;
  description: string;
  creatorUsername: string;
  image: string | null;
  grimoireId: string | null; // This links to a Grimoire (data source)
  sessionNotes?: string | null;
  sessionNotesDate?: string | null;
  bestiary: Monster[];
  notes: Note[];
  
  // New properties for advanced settings
  inventorySettings: {
    type: 'free' | 'limited';
    defaultSize?: number;
    ammo?: AmmoSettings;
    playerSizes?: Record<string, number>;
    weightDefault?: number;
    playerWeights?: Record<string, number>;
    /** Dürfen Spieler einen Rucksack anlegen? Nur `false` schaltet es ab. */
    backpack?: boolean;
    /** Beutel im Hauptinventar (Standard für alle Spieler), fehlt = `DEFAULT_BAGS`. */
    bags?: BagDef[];
    /** Abweichungen je Spieler (Key = Username). */
    playerBags?: Record<string, PlayerBagSettings>;
    /** Ausrüstungsplätze: erlaubte Kategorien/Items je Platz, ersetzt für eingetragene Plätze den Standard der Vorlage. */
    equipSlots?: EquipSlotSettings;
  };
   userPermissions: {
    [username: string]: PlayerPermissions;
  };

  // Time and Weather Tracking
  calendarSettings: {
    daysPerMonth: number;
    monthsPerYear: number;
    yearName: string;
  };
  weatherSettings: {
    predefinedConditions: PredefinedWeatherCondition[];
    regions: WeatherRegion[];
  };
  tracking: {
    currentDate: {
        day: number;
        month: number;
        year: number;
    };
    currentTimeOfDay: TimeOfDay;
    currentRegionId: string | null;
    currentWeather: string | null; // Name of the current weather condition
    visibility: {
        showDate: boolean;
        showTimeOfDay: boolean;
        showWeather: boolean;
        showRegion: boolean;
    }
  };
}

export interface Category {
  id: string;
  name: string;
  order: number;
}

export interface Rarity {
    id: string;
    name: string;
    color: string; // hex color string
    order: number;
}

export interface RecipeComponent {
  // Recipes are now the base components
  recipeId: string;
  name?: string | null;
  quantity: string; 
}

export interface Recipe {
  id: string;
  name: string;
  description: string;
  secretDescription: string | null;
  categoryIds: string[];
  rarityId: string;
  components: RecipeComponent[];
  image?: string | null;
  value: string | null;
  aliases: string | null;
  isFood: boolean;
  isBackpack: boolean;
  metadata: Record<string, any> | null;
  /** Vom Backend gesetzt: Zugriffsstufe des aktuellen Users (Spieler bekommen gefilterte Rezepte). */
  permissionLevel?: PermissionLevel;
}

export interface UserCampaignInventory {
    items: InventoryItem[];
    maxSize?: number; // Overrides campaign default if set
}

export interface DamageType {
  id: number;
  name: string;
  category: string;
}

export interface Questboard {
    id: string;
    campaignId: string;
    cityName: string;
    /** Für Spieler verborgen (nur der DM bekommt solche Bretter). */
    hidden?: boolean;
    quests: Quest[];
}

export interface Quest {
    id: string;
    questBoardId: string;
    name: string;
    description: string | null;
    type: 'guild' |'personal' | 'main' | 'other';
    reward: string;
    status: 'accepted' | 'done' | 'declined' | 'none';
    /** Wer die Quest angenommen hat (vom Backend gesetzt). */
    acceptedBy?: { username: string; name: string; image: string | null } | null;
    /** Für Spieler verborgen (nur der DM bekommt solche Aufträge). */
    hidden?: boolean;
}

export interface Session {
    id: string | null;
    campaignId: string;
    name: string;
    date: Date;
    number: number;
}

export interface SessionLog {
    id: string;
    sessionId?: string;
    campaignId?: string;
    creatorId?: string;
    /** @deprecated Backend liefert creatorId; userName ist ein Altfeld. */
    userName?: string;
    time: Date;
    logLevel: DbLogLevel;
    message: string;
    /** Charaktername/-bild des Erstellers, sonst Username/Benutzerbild. */
    creator?: { name: string; image: string | null } | null;
    /** `message` in Teilen mit aufgelösten Verweisen (Backend ≥ 2.18). */
    parts?: LogPart[];
}

export interface SessionNote {
    id: string;
    sessionId: string;
    note: string;
    /** Aufgelöste Verweise im Markdown, Schlüssel `<typ>:<id>` (Backend ≥ 2.18). */
    refs?: Record<string, ResolvedRef>;
}

export interface SessionWithLogs extends Session {
    logs: SessionLog[];
    note: SessionNote;
}
/** Payload für PUT /api/campaigns/:id/settings */
export interface CampaignUpdateData {
    name: string;
    description: string | undefined;
    grimoireId: string | null;
    image: string | null;
    inventorySettings: Campaign['inventorySettings'];
    userPermissions: { [username: string]: PlayerPermissions };
    /** @deprecated Wird vom Backend ignoriert – Inventargröße pro Spieler: `inventorySettings.playerSizes`. */
    userInventories?: Record<string, { maxSize?: number | null }>;
    calendarSettings: Campaign['calendarSettings'];
    weatherSettings: Campaign['weatherSettings'];
    tracking: Campaign['tracking'];
    /** Fehlt = unverändert. */
    tabSettings?: TabSettings;
}

/** Einheitliches Fehlerformat der API */
export interface ApiErrorBody {
    error: string;
    requestId?: string;
    /** Maschinenlesbarer Grund, z. B. "password_change_required". */
    code?: string;
}
