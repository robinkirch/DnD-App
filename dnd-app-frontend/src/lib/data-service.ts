import type {
    Campaign, CampaignUpdateData, Category, CreateCampaign, DamageType, Grimoire, InventoryItem, Monster, Note, Quest,
    Questboard, Rarity, Recipe, Session, SessionLog, SessionWithLogs, User, UserDTO,
} from './types';
import type { CampaignInvite, InvitePreview, CampaignRecoveryEntry, CapacityResponse, FormerPlayer, ItemPackage, ItemPackageImportResult, ItemPackageSummary, InventoryTarget, MoveResult, Onboarding, Recovery, TemporaryPasswordResponse, UpdateProfileResponse } from '@tavern/shared/schemas';
import type { CombatParticipantInput, CombatParticipantUpdate, CombatSpendInput, CombatStartInput, CombatState, CombatTurnInput, Creature, CreatureImportResult, CreatureInput, CreatureRevealInclude, CreaturePackageContent, CreaturePackageSummary, CreatureSummary, SoundState, SpellImportResult } from '@tavern/shared/schemas';
import type { CampaignDocument, DocumentSyncInput, DocumentSyncResponse, DocumentVersion, DocumentVersionState } from '@tavern/shared/schemas';
import type { StorageStats, LivePresenceEntry, MapFog, MapFogInput, MapInfo, MapMarker, MapMarkerInput, MapMarkerUpdate, MapsResponse, MapDoor, MapStroke, MapStrokeInput, MapStrokeUpdate, MapVisionInfo, MapLighting, MapLightInput } from '@tavern/shared/schemas';
import { SPECIAL_ITEM_IDS, type CampaignDesign, type LivePresenceWhere, type FogStyle, type MapDoorState, type MapScene, type MapVision, type MapStamp, type CharacterData, type CreatureValues, type EquippedItem, type GameTemplate, type ItemTemplateData, type TemplateLabel } from '@tavern/shared';
import type {
    campaignTemplateSchema, characterImportResponseSchema, characterResponseSchema, progressionAwardSchema, progressionStateSchema, rollRequestSchema, rollResponseSchema,
    spellSchema, templateDetailSchema, templateIssueSchema, templateSummarySchema, updateCampaignTemplateSchema, z,
} from '@tavern/shared/schemas';
import api from './api';
import { ApiError } from './api-error';
import { STORAGE_KEYS } from './config';

/**
 * Alle API-Aufrufe (API 2.0). Vertrag: `../dnd-app-backend/docs/openapi.json` bzw. Swagger UI unter /api/docs.
 * Fehler kommen als `ApiError` (siehe lib/api.ts) – hier ist kein try/catch nötig.
 *
 * Kampagneninhalte laufen über `/campaigns/:campaignId/…` (keine grimoireId nötig),
 * die Grimoire-Verwaltung über `/grimoires/:grimoireId/…`.
 */

export type { InventoryTarget, MoveResult } from '@tavern/shared/schemas';

const enc = encodeURIComponent;
const campaignPath = (campaignId: string, path = '') => `/campaigns/${enc(campaignId)}${path}`;
const grimoirePath = (grimoireId: string, path = '') => `/grimoires/${enc(grimoireId)}${path}`;

/** Datum als lokales YYYY-MM-DD (DB-Spalte DATE, ohne Zeitzonenverschiebung). */
const toLocalDate = (value: Date | string) => {
    if (typeof value === 'string') return value.slice(0, 10);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
};

// ============================================================================= Kampagnen

/** Alle Kampagnen des angemeldeten Users. */
export async function getCampaignsForUser(): Promise<Campaign[]> {
    return (await api.get('/campaigns')).data;
}

/** Kampagne mit allen Einstellungen; null, wenn sie nicht existiert oder kein Zugriff besteht. */
export async function getCampaignById(id: string): Promise<Campaign | null> {
    try {
        return (await api.get(campaignPath(id))).data;
    } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
        throw error;
    }
}

/** Felder zum Anlegen einer Kampagne (Ersteller = angemeldeter User). */
export type NewCampaignData = Pick<CreateCampaign, 'name' | 'description' | 'grimoireId' | 'image'> & { templateId?: string };

export async function createCampaign(campaignData: NewCampaignData): Promise<Campaign> {
    return (await api.post('/campaigns', campaignData)).data;
}

/** Alle Einstellungen der Kampagne speichern (nur DM). */
export async function updateCampaignSettings(campaignId: string, data: CampaignUpdateData): Promise<Campaign> {
    return (await api.put(campaignPath(campaignId), data)).data;
}

/** Aktiver Einladungslink (nur DM), sonst null. */
export async function getCampaignInvite(campaignId: string): Promise<CampaignInvite | null> {
    return (await api.get(campaignPath(campaignId, '/invite'))).data.invite;
}

/** Neuer Einladungslink; ein bisheriger wird ungültig. */
export async function createCampaignInvite(campaignId: string, days: number): Promise<CampaignInvite> {
    return (await api.post(campaignPath(campaignId, '/invite'), { days })).data;
}

export async function deleteCampaignInvite(campaignId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, '/invite'));
}

/** Spieler entfernen (nur DM); der Einladungslink wird dabei ungültig. */
export async function removeCampaignPlayer(campaignId: string, username: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/players/${enc(username)}`));
}

export async function lookupInvite(token: string): Promise<InvitePreview> {
    return (await api.post('/invites/lookup', { token })).data;
}

export async function acceptInvite(token: string): Promise<{ campaignId: string }> {
    return (await api.post('/invites/accept', { token })).data;
}

export async function copyCampaign(campaignId: string): Promise<Campaign> {
    return (await api.post(campaignPath(campaignId, '/copy'))).data;
}

export async function deleteCampaign(id: string): Promise<void> {
    await api.delete(campaignPath(id));
}

export async function updateCampaignTracking(campaignId: string, tracking: Campaign['tracking']): Promise<Campaign['tracking']> {
    return (await api.patch(campaignPath(campaignId, '/tracking'), { tracking })).data.tracking;
}

/** Grimoire aus Sicht einer Kampagne (Rezepte nach den Rechten des Users gefiltert). */
export async function getCampaignGrimoire(campaignId: string): Promise<Grimoire> {
    return (await api.get(campaignPath(campaignId, '/grimoire'))).data;
}

export async function fetchDamageTypes(campaignId: string): Promise<DamageType[]> {
    return (await api.get(campaignPath(campaignId, '/damage-types'))).data;
}

// ============================================================================= Grimoire-Verwaltung

export async function getGrimoiresByUsername(): Promise<Grimoire[]> {
    return (await api.get('/grimoires')).data;
}

/** Vollständiges Grimoire (Ersteller oder DM einer Kampagne mit diesem Grimoire). */
export async function getGrimoireById(id: string): Promise<Grimoire> {
    return (await api.get(grimoirePath(id))).data;
}

export async function createGrimoire(input: Required<Pick<Grimoire, 'name' | 'description' | 'connectionString' | 'color' | 'symbol'>>): Promise<Grimoire> {
    const created = (await api.post('/grimoires', input)).data;
    return { ...created, categories: [], rarities: [], recipes: [] };
}

export async function deleteGrimoire(id: string): Promise<void> {
    await api.delete(grimoirePath(id));
}

export async function updateGrimoire(grimoire: Pick<Grimoire, 'id' | 'name' | 'description' | 'connectionString' | 'color' | 'symbol'>): Promise<Grimoire> {
    return (await api.put(grimoirePath(grimoire.id), {
        name: grimoire.name,
        description: grimoire.description,
        connectionString: grimoire.connectionString || undefined,
        color: grimoire.color,
        symbol: grimoire.symbol,
    })).data;
}

/** Rezept speichern: mit ID = anlegen oder ersetzen (PUT), ohne ID = neu (POST). */
export async function saveRecipe(grimoireId: string, recipe: Recipe): Promise<Recipe> {
    return recipe.id
        ? (await api.put(grimoirePath(grimoireId, `/recipes/${enc(recipe.id)}`), recipe)).data
        : (await api.post(grimoirePath(grimoireId, '/recipes'), recipe)).data;
}

export async function deleteRecipe(grimoireId: string, recipeId: string): Promise<void> {
    await api.delete(grimoirePath(grimoireId, `/recipes/${enc(recipeId)}`));
}

export async function saveCategory(grimoireId: string, category: Category): Promise<Category> {
    return category.id
        ? (await api.put(grimoirePath(grimoireId, `/categories/${enc(category.id)}`), category)).data
        : (await api.post(grimoirePath(grimoireId, '/categories'), category)).data;
}

export async function deleteCategory(grimoireId: string, categoryId: string): Promise<void> {
    await api.delete(grimoirePath(grimoireId, `/categories/${enc(categoryId)}`));
}

export async function clearCategories(grimoireId: string): Promise<void> {
    await api.delete(grimoirePath(grimoireId, '/categories'));
}

export async function saveRarity(grimoireId: string, rarity: Rarity): Promise<Rarity> {
    return rarity.id
        ? (await api.put(grimoirePath(grimoireId, `/rarities/${enc(rarity.id)}`), rarity)).data
        : (await api.post(grimoirePath(grimoireId, '/rarities'), rarity)).data;
}

export async function deleteRarity(grimoireId: string, rarityId: string): Promise<void> {
    await api.delete(grimoirePath(grimoireId, `/rarities/${enc(rarityId)}`));
}

export async function clearRarities(grimoireId: string): Promise<void> {
    await api.delete(grimoirePath(grimoireId, '/rarities'));
}

// ============================================================================= Bestiarium & Notizen

export async function getMonsters(campaignId: string): Promise<Monster[]> {
    return (await api.get(campaignPath(campaignId, '/monsters'))).data;
}

export async function saveMonster(campaignId: string, monster: Monster): Promise<Monster> {
    return monster.id
        ? (await api.put(campaignPath(campaignId, `/monsters/${enc(monster.id)}`), monster)).data
        : (await api.post(campaignPath(campaignId, '/monsters'), monster)).data;
}

export async function deleteMonster(campaignId: string, monsterId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/monsters/${enc(monsterId)}`));
}

export async function getNotes(campaignId: string): Promise<Note[]> {
    return (await api.get(campaignPath(campaignId, '/notes'))).data;
}

export async function saveNote(campaignId: string, note: Note): Promise<Note> {
    return note.id
        ? (await api.put(campaignPath(campaignId, `/notes/${enc(note.id)}`), note)).data
        : (await api.post(campaignPath(campaignId, '/notes'), note)).data;
}

export async function deleteNote(campaignId: string, noteId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/notes/${enc(noteId)}`));
}

// ============================================================================= Questboards

export async function getAllQuestBoards(campaignId: string): Promise<Questboard[]> {
    return (await api.get(campaignPath(campaignId, '/questboards'))).data;
}

export async function addQuestBoard(campaignId: string, board: Pick<Questboard, 'cityName'> & { id?: string; hidden?: boolean }): Promise<Questboard> {
    return (await api.post(campaignPath(campaignId, '/questboards'), board)).data;
}

/** Nur DM: Brett verbergen oder aufdecken. */
export async function setQuestBoardHidden(campaignId: string, boardId: string, hidden: boolean): Promise<Questboard> {
    return (await api.patch(campaignPath(campaignId, `/questboards/${enc(boardId)}`), { hidden })).data;
}

export async function deleteQuestboard(campaignId: string, boardId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/questboards/${enc(boardId)}`));
}

export async function addQuest(campaignId: string, boardId: string, quest: Quest): Promise<Quest> {
    return (await api.post(campaignPath(campaignId, `/questboards/${enc(boardId)}/quests`), quest)).data;
}

export async function updateQuest(campaignId: string, boardId: string, quest: Quest): Promise<Quest> {
    return (await api.put(campaignPath(campaignId, `/questboards/${enc(boardId)}/quests/${enc(quest.id)}`), quest)).data;
}

export async function deleteQuest(campaignId: string, boardId: string, questId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/questboards/${enc(boardId)}/quests/${enc(questId)}`));
}

// ============================================================================= Inventar

/** Metadaten des Rezepts und des Items zusammenführen (Client-Felder isFood, foodValue, isQuestItem, isForSale). */
function mapInventoryData(data: any[]): InventoryItem[] {
    const safeParse = (val: unknown) => {
        if (!val) return {};
        if (typeof val === 'object') return val as Record<string, any>;
        try { return JSON.parse(String(val)); } catch { return {}; }
    };
    return data.map(item => {
        const meta = { ...safeParse(item.metadata), ...safeParse(item.customMetadata) };
        return {
            ...item,
            metadata: meta,
            isFood: Boolean(meta.isFood || item.isFood),
            foodValue: meta.food || meta.foodValue || null,
            isQuestItem: Boolean(meta.isQuestItem),
            isForSale: Boolean(meta.isForSale),
        };
    });
}

/** Item-Felder für Anlegen/Ändern (ohne Client-Felder wie `image`). */
const itemPayload = (item: InventoryItem) => {
    const { image: _image, foodValue: _food, isQuestItem: _quest, isForSale: _sale, ...rest } = item as any;
    return rest;
};

/** Eigenes Hauptinventar ("default") oder ein Gruppeninventar. */
export async function getInventory(campaignId: string, inventoryName: string = 'default'): Promise<InventoryItem[]> {
    const path = !inventoryName || inventoryName === 'default' ? '/inventory' : `/inventory/groups/${enc(inventoryName)}`;
    return mapInventoryData((await api.get(campaignPath(campaignId, path))).data);
}

/** Hauptinventar eines Spielers (selbst oder als DM). */
export async function getPlayerInventory(campaignId: string, username: string): Promise<InventoryItem[]> {
    return mapInventoryData((await api.get(campaignPath(campaignId, `/inventory/players/${enc(username)}`))).data);
}

/** DM: entfernte Spieler, die noch Items oder Geld haben. */
export async function getFormerPlayers(campaignId: string): Promise<FormerPlayer[]> {
    return (await api.get(campaignPath(campaignId, '/inventory/former-players'))).data;
}

/** Kapazität des Hauptinventars eines Spielers. `capacity` null = unbegrenzt (Modus "free"). */
export async function getPlayerInventoryCapacity(campaignId: string, username: string): Promise<CapacityResponse> {
    return (await api.get(campaignPath(campaignId, `/inventory/players/${enc(username)}/capacity`))).data;
}

/** Neues Item im eigenen Inventar bzw. im Gruppeninventar `item.inventoryName`. */
export async function addItemToInventory(campaignId: string, item: InventoryItem): Promise<{ itemId: string }> {
    return (await api.post(campaignPath(campaignId, '/inventory/items'), itemPayload(item))).data;
}

/** DM: neues Item ins Hauptinventar eines Spielers. */
export async function addItemToInventoryToPlayer(campaignId: string, item: InventoryItem, targetPlayer: string): Promise<{ itemId: string }> {
    return (await api.post(campaignPath(campaignId, '/inventory/items'), { ...itemPayload(item), owner: targetPlayer })).data;
}

export async function updateItemInInventory(campaignId: string, item: InventoryItem): Promise<{ itemId: string }> {
    return (await api.put(campaignPath(campaignId, `/inventory/items/${enc(item.id)}`), itemPayload(item))).data;
}

/**
 * Item verschieben. Ziel: Hauptinventar eines Spielers (`{ kind: 'player', username }`, auch das eigene)
 * oder Gruppeninventar (`{ kind: 'group', name }`). `slot` nur innerhalb desselben Containers.
 */
export async function moveItem(campaignId: string, itemId: string, target: InventoryTarget, slot?: number | null, bagId?: string | null): Promise<MoveResult> {
    return (await api.post(campaignPath(campaignId, `/inventory/items/${enc(itemId)}/move`), { target, slot: slot ?? null, ...(bagId ? { bagId } : {}) })).data;
}

/** Eigener Name eines Beutels (`null` = Name aus den Einstellungen). Spieler selbst oder DM. */
export async function renameBag(campaignId: string, username: string, bagId: string, name: string | null): Promise<void> {
    await api.put(campaignPath(campaignId, `/inventory/players/${enc(username)}/bags/${enc(bagId)}`), { name });
}

/** Item auf einen Munitionsplatz legen (`slot` fehlt: gleiche Munition, sonst erster freier Platz). `username` nur für den DM. */
export async function moveItemToAmmo(campaignId: string, itemId: string, options: { slot?: number | null; username?: string } = {}): Promise<MoveResult> {
    return (await api.post(campaignPath(campaignId, `/inventory/items/${enc(itemId)}/ammo`), { slot: options.slot ?? null, username: options.username })).data;
}

/** Rucksack anlegen/wechseln (`itemId`) oder ablegen (`null`, "0" oder die Sonder-ID „Kein Rucksack“). */
export async function updateBackPack(campaignId: string, itemId: string | null, username: string): Promise<void> {
    const remove = itemId === null || itemId === '0' || itemId === SPECIAL_ITEM_IDS.StandardBag;
    await api.put(campaignPath(campaignId, `/inventory/players/${enc(username)}/backpack`), { itemId: remove ? null : itemId });
}

/** Stapel teilen; ohne `target` bleibt der neue Stapel im selben Container. */
export async function splitInventoryItem(campaignId: string, itemId: string, amount: number, target?: InventoryTarget): Promise<{ newItemId: string; slot: number; isTemporary: boolean }> {
    return (await api.post(campaignPath(campaignId, `/inventory/items/${enc(itemId)}/split`), { amount, target })).data;
}

export async function changeAmountInventoryItem(campaignId: string, itemId: string, quantity: number): Promise<void> {
    await api.patch(campaignPath(campaignId, `/inventory/items/${enc(itemId)}/quantity`), { quantity });
}

export async function deleteInventoryItem(campaignId: string, itemId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/inventory/items/${enc(itemId)}`));
}

/** Eigenes Geld als `{ id, value: "gold,silver,copper" }`. */
export async function getPlayerMoney(campaignId: string): Promise<{ id: string; value: string }> {
    return (await api.get(campaignPath(campaignId, '/inventory/money'))).data;
}

export async function updatePlayerMoney(campaignId: string, value: string): Promise<void> {
    await api.put(campaignPath(campaignId, '/inventory/money'), { value });
}

/** `sources`: fehlende Zutaten (Zutat-Rezept-ID → Gruppeninventar); das eigene Inventar wird immer zuerst genutzt. */
export async function craftItem(campaignId: string, recipeId: string, quantity = 1, sources?: Record<string, string>): Promise<{ itemId: string }> {
    const body = sources && Object.keys(sources).length > 0 ? { recipeId, quantity, sources } : { recipeId, quantity };
    return (await api.post(campaignPath(campaignId, '/inventory/craft'), body)).data;
}

// ============================================================================= Account

/**
 * Profil ändern (PATCH /me). Die Antwort enthält das neue Token (der Username steckt im Token);
 * übernehmen mit `updateSession()` aus dem Auth-Context. Teilfehler in Grimoire-DBs stehen in `failedGrimoires`.
 */
export async function updateUser(userData: UserDTO): Promise<UpdateProfileResponse> {
    const characterNames = Object.fromEntries(
        Object.entries(userData.characterData ?? {}).map(([campaignId, data]) => [campaignId, data.characterName ?? '']),
    );
    // Charakterbild je Kampagne: URL = unverändert, Data-URI = neu, null = entfernen; fehlt = nicht anfassen
    const characterImages = Object.fromEntries(
        Object.entries(userData.characterData ?? {})
            .filter(([, data]) => data.characterImage !== undefined)
            .map(([campaignId, data]) => [campaignId, data.characterImage ?? null]),
    );
    return (await api.patch('/me', {
        currentPassword: userData.oldPassword,
        username: userData.newUsername !== userData.oldUsername ? userData.newUsername : undefined,
        newPassword: userData.newPassword || undefined,
        avatar: userData.avatar,
        characterNames,
        characterImages,
    })).data;
}

/** Eigenes Profil (Benutzerbild als frische signierte URL). */
export async function getMe(): Promise<{ username: string; role: User['role']; avatar: string | null; recovery?: Recovery }> {
    return (await api.get('/me')).data;
}

/** DM: Spieler der Kampagne und ob ihr Passwort per Einmal-Passwort zurückgesetzt werden kann. */
export async function getAccountRecovery(campaignId: string): Promise<CampaignRecoveryEntry[]> {
    return (await api.get(campaignPath(campaignId, '/account-recovery'))).data;
}

/** DM: Einmal-Passwort für einen Spieler erzeugen (wird nur einmal angezeigt). */
export async function createTemporaryPassword(campaignId: string, username: string): Promise<TemporaryPasswordResponse> {
    return (await api.post(campaignPath(campaignId, `/players/${enc(username)}/temporary-password`))).data;
}

/** Login-Sperre eines Spielers nach zu vielen Fehlversuchen aufheben (nur DM). */
export async function resetLoginLock(campaignId: string, username: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/players/${enc(username)}/login-lock`));
}

/** Einführung: gesehene Touren und zuletzt gelesene Changelog-Version (am Account gespeichert). */
export async function getOnboarding(): Promise<Onboarding> {
    return (await api.get('/me/onboarding')).data;
}

/** `completedTours` werden ergänzt, `resetTours` leert die Liste vorher. */
export async function updateOnboarding(patch: { completedTours?: string[]; lastSeenChangelog?: string; resetTours?: boolean }): Promise<Onboarding> {
    return (await api.patch('/me/onboarding', patch)).data;
}

/** Speicherstatistik (nur DMs): belegter Platz je Kampagne und Grimoire. */
export async function getStorageStats(): Promise<StorageStats> {
    return (await api.get('/me/storage')).data;
}

/** Charakternamen des angemeldeten Users je Kampagne. */
export async function getCharacterData(): Promise<Record<string, { campaignName: string; characterName: string; characterImage: string | null }>> {
    return (await api.get('/me/characters')).data;
}

// ============================================================================= Sessions

const toLog = (log: any): SessionLog => ({ ...log, time: new Date(log.time) });
const toSession = (session: any): Session => ({ ...session, date: new Date(session.date) });

export async function getFullSessions(campaignId: string): Promise<SessionWithLogs[]> {
    const data = (await api.get(campaignPath(campaignId, '/sessions'))).data;
    return data.map((s: any) => ({ ...s, date: new Date(s.date), logs: s.logs.map(toLog), note: s.note }));
}

export async function getSessionLogs(campaignId: string, sessionId: string): Promise<SessionLog[]> {
    return (await api.get(campaignPath(campaignId, `/sessions/${enc(sessionId)}/logs`))).data.map(toLog);
}

/** Logs, die noch keiner Session zugeordnet sind. */
export async function getOtherLogs(campaignId: string): Promise<SessionLog[]> {
    return (await api.get(campaignPath(campaignId, '/logs/unassigned'))).data.map(toLog);
}

export async function saveSession(campaignId: string, session: Pick<Session, 'name' | 'date' | 'number'> & { id?: string | null }): Promise<Session> {
    const { id, ...rest } = session;
    return toSession((await api.post(campaignPath(campaignId, '/sessions'), { ...rest, ...(id ? { id } : {}), date: toLocalDate(session.date) })).data);
}

export async function updateSession(campaignId: string, sessionId: string, session: Pick<Session, 'name' | 'date' | 'number'>): Promise<Session> {
    return toSession((await api.put(campaignPath(campaignId, `/sessions/${enc(sessionId)}`), { ...session, date: toLocalDate(session.date) })).data);
}

export async function deleteSession(campaignId: string, sessionId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/sessions/${enc(sessionId)}`));
}

export async function updateSessionNote(campaignId: string, sessionId: string, note: string): Promise<{ id: string; sessionId: string; note: string | null }> {
    return (await api.put(campaignPath(campaignId, `/sessions/${enc(sessionId)}/note`), { note })).data;
}

// ============================================================================= Spielvorlagen

export type TemplateSummary = z.output<typeof templateSummarySchema>;
export type TemplateIssue = z.output<typeof templateIssueSchema>;
export type TemplateDetail = Omit<z.output<typeof templateDetailSchema>, 'draft' | 'published'> & { draft: GameTemplate | null; published: GameTemplate | null };
export type CampaignTemplateInfo = Omit<z.output<typeof campaignTemplateSchema>, 'template'> & { template: GameTemplate };
export type CharacterRecord = Omit<z.output<typeof characterResponseSchema>, 'data' | 'equipped'> & { data: CharacterData; equipped: EquippedItem[] };
export type RollRecord = z.output<typeof rollResponseSchema>;
export type ProgressionState = z.output<typeof progressionStateSchema>;
export type SpellRecord = z.output<typeof spellSchema>;
export type RollRequest = z.input<typeof rollRequestSchema>;

export async function getTemplates(): Promise<TemplateSummary[]> {
    return (await api.get('/templates')).data;
}

export async function getTemplate(id: string): Promise<TemplateDetail> {
    return (await api.get(`/templates/${enc(id)}`)).data;
}

/** Neue Vorlage: leer, als Kopie (`copyFrom`) oder aus importiertem JSON (`template`). */
export async function createTemplate(input: { name: string; copyFrom?: string; template?: unknown }): Promise<TemplateDetail> {
    return (await api.post('/templates', input)).data;
}

export async function saveTemplateDraft(id: string, template: GameTemplate): Promise<TemplateDetail> {
    return (await api.put(`/templates/${enc(id)}/draft`, { template })).data;
}

export async function discardTemplateDraft(id: string): Promise<TemplateDetail> {
    return (await api.delete(`/templates/${enc(id)}/draft`)).data;
}

export async function publishTemplate(id: string): Promise<TemplateDetail> {
    return (await api.post(`/templates/${enc(id)}/publish`)).data;
}

export async function getTemplateVersion(id: string, version: number): Promise<{ templateId: string; version: number; template: GameTemplate }> {
    return (await api.get(`/templates/${enc(id)}/versions/${version}`)).data;
}

export async function deleteTemplate(id: string): Promise<void> {
    await api.delete(`/templates/${enc(id)}`);
}

export async function getCampaignTemplate(campaignId: string): Promise<CampaignTemplateInfo> {
    return (await api.get(campaignPath(campaignId, '/template'))).data;
}

export async function updateCampaignTemplate(campaignId: string, patch: z.input<typeof updateCampaignTemplateSchema>): Promise<CampaignTemplateInfo> {
    return (await api.patch(campaignPath(campaignId, '/template'), patch)).data;
}

export async function getCharacters(campaignId: string): Promise<CharacterRecord[]> {
    return (await api.get(campaignPath(campaignId, '/characters'))).data;
}

export async function getCharacter(campaignId: string, username: string): Promise<CharacterRecord> {
    return (await api.get(campaignPath(campaignId, `/characters/${enc(username)}`))).data;
}

/**
 * Charakter speichern. Mit `baseUpdatedAt` (Stand, auf dem der Entwurf beruht) prüft der Server, ob inzwischen jemand
 * anderes gespeichert hat → `ApiError` 409, der aktuelle Stand steht dann in `error.response.data.current`.
 */
export async function saveCharacter(campaignId: string, username: string, data: CharacterData, baseUpdatedAt?: number | null): Promise<CharacterRecord> {
    return (await api.put(campaignPath(campaignId, `/characters/${enc(username)}`), { data, ...(baseUpdatedAt !== undefined ? { baseUpdatedAt } : {}) })).data;
}

/** Startausrüstung eines Katalog-Eintrags (`<katalog>:<eintrag>`) einmal ins Hauptinventar übernehmen. */
export async function takeStartItems(campaignId: string, username: string, id: string): Promise<CharacterRecord> {
    return (await api.post(campaignPath(campaignId, `/characters/${enc(username)}/start-items`), { id })).data;
}

export async function applyCharacterEvent(campaignId: string, username: string, event: string): Promise<CharacterRecord> {
    return (await api.post(campaignPath(campaignId, `/characters/${enc(username)}/events`), { event })).data;
}

/** Zauber wirken; `slot` = Ressource des Zauberplatzes, null = ohne; `item` = Zauber eines ausgerüsteten Items. */
export async function castSpell(campaignId: string, username: string, spell: string, slot: string | null, item?: { itemId: string; level?: number }): Promise<CharacterRecord> {
    return (await api.post(campaignPath(campaignId, `/characters/${enc(username)}/cast`), { spell, ...(slot ? { slot } : {}), ...(item ?? {}) })).data;
}

/** Verbleibende Ladungen eines Items von Hand setzen. */
export async function setItemCharges(campaignId: string, username: string, itemId: string, current: number): Promise<CharacterRecord> {
    return (await api.put(campaignPath(campaignId, `/characters/${enc(username)}/items/${enc(itemId)}/charges`), { current })).data;
}

export async function advanceCharacter(campaignId: string, username: string, track: string, choices: Record<string, Record<string, unknown>>): Promise<CharacterRecord> {
    return (await api.post(campaignPath(campaignId, `/characters/${enc(username)}/advance`), { track, choices })).data;
}

/** Letzten Aufstieg rückgängig machen (`id` = `record.lastAdvance.id`). */
export async function undoAdvance(campaignId: string, username: string, id: string): Promise<CharacterRecord> {
    return (await api.post(campaignPath(campaignId, `/characters/${enc(username)}/undo-advance`), { id })).data;
}

export type CharacterImportResult = Omit<z.output<typeof characterImportResponseSchema>, 'character'> & { character: CharacterRecord | null };

/**
 * Charakter importieren (nur DM), vorerst PDF-Export von D&D Beyond. `apply: false` = nur Vorschau;
 * `apply: true` ersetzt Charakter und Aufstiegs-Historie, mit `inventory` auch das Hauptinventar des Spielers.
 */
export type ImportUnits = 'auto' | 'ft' | 'm';

export async function importCharacter(campaignId: string, username: string, file: string, apply: boolean, units: ImportUnits = 'auto', inventory = true): Promise<CharacterImportResult> {
    return (await api.post(campaignPath(campaignId, `/characters/${enc(username)}/import`), { source: 'dndbeyond-pdf', file, apply, units, inventory })).data;
}

export async function requestAdvance(campaignId: string, username: string, track: string): Promise<CharacterRecord> {
    return (await api.post(campaignPath(campaignId, `/characters/${enc(username)}/request`), { track })).data;
}

export async function approveAdvance(campaignId: string, username: string, track: string, approve: boolean): Promise<CharacterRecord> {
    return (await api.post(campaignPath(campaignId, `/characters/${enc(username)}/approve`), { track, approve })).data;
}

export async function awardProgression(campaignId: string, input: z.input<typeof progressionAwardSchema>): Promise<CharacterRecord[]> {
    return (await api.post(campaignPath(campaignId, '/progression/award'), input)).data;
}

export async function getProgression(campaignId: string): Promise<ProgressionState> {
    return (await api.get(campaignPath(campaignId, '/progression'))).data;
}

export async function startPhase(campaignId: string, track: string): Promise<ProgressionState> {
    return (await api.post(campaignPath(campaignId, '/progression/phase'), { track })).data;
}

export async function confirmPhase(campaignId: string, apply: boolean): Promise<ProgressionState> {
    return (await api.post(campaignPath(campaignId, '/progression/phase/confirm'), { apply })).data;
}

export async function getRolls(campaignId: string, limit = 20): Promise<RollRecord[]> {
    return (await api.get(campaignPath(campaignId, '/rolls'), { params: { limit } })).data;
}

/**
 * Würfel-Warteschlange: neue Würfe seit `after` (ohne `after`: nur der aktuelle Stand). `clockOffset` = Serverzeit − Geräteuhr in ms
 * (Mitte der Anfrage), `null`, wenn der Server keine Zeit mitschickt.
 */
export async function getRollFeed(campaignId: string, after?: number): Promise<{ cursor: number; rolls: RollRecord[]; clockOffset: number | null; roundTrip: number }> {
    const sent = Date.now();
    const data = (await api.get(campaignPath(campaignId, '/rolls/feed'), { params: after === undefined ? {} : { after } })).data;
    const received = Date.now();
    return { cursor: data.cursor, rolls: data.rolls, clockOffset: typeof data.now === 'number' ? data.now - (sent + received) / 2 : null, roundTrip: received - sent };
}

/** Eigenes Design der Kampagnenseiten in dieser Kampagne. */
export async function setCampaignDesign(campaignId: string, design: CampaignDesign): Promise<void> {
    await api.put(campaignPath(campaignId, '/design'), { design });
}

/** Eigene Würfelfarbe in einer Kampagne (`#rrggbb`), `null` = automatisch. */
export async function setDiceColor(campaignId: string, diceColor: string | null): Promise<void> {
    await api.put(campaignPath(campaignId, '/dice-color'), { diceColor });
}

/** Aufzeichnung der 3D-Würfel eines Wurfs hochladen (nur der Würfelnde, einmalig). */
export async function uploadRollAnimation(campaignId: string, rollId: string, recording: string): Promise<void> {
    await api.put(campaignPath(campaignId, `/rolls/${enc(rollId)}/animation`), { recording });
}

/** Aufzeichnung eines Wurfs (`null`, solange der Würfelnde sie nicht hochgeladen hat). */
export async function getRollAnimation(campaignId: string, rollId: string): Promise<string | null> {
    return (await api.get(campaignPath(campaignId, `/rolls/${enc(rollId)}/animation`))).data.recording;
}

export async function rollDice(campaignId: string, request: RollRequest): Promise<RollRecord> {
    return (await api.post(campaignPath(campaignId, '/rolls'), request)).data;
}

export async function getSpells(campaignId: string): Promise<SpellRecord[]> {
    return (await api.get(campaignPath(campaignId, '/spells'))).data;
}

export type { SpellImportResult };

/** Eigene Zauber aus einer Datei (nur DM); Einträge wie in der Zauberliste der Vorlage. Vorhandene bleiben unverändert. */
export async function importSpells(campaignId: string, spells: { label: TemplateLabel }[]): Promise<SpellImportResult> {
    return (await api.post(campaignPath(campaignId, '/spells/import'), { spells })).data;
}

/** Alle Zauber aus dem Charakter-PDF von D&D Beyond (nur DM): Werte ohne Beschreibung, `file` = Data-URI. */
export async function importSpellsPdf(campaignId: string, file: string): Promise<SpellImportResult> {
    return (await api.post(campaignPath(campaignId, '/spells/import-pdf'), { file })).data;
}

export async function createSpell(campaignId: string, label: TemplateLabel, data: Record<string, unknown>): Promise<SpellRecord> {
    return (await api.post(campaignPath(campaignId, '/spells'), { label, data })).data;
}

export async function updateSpell(campaignId: string, key: string, label: TemplateLabel, data: Record<string, unknown>): Promise<SpellRecord> {
    return (await api.put(campaignPath(campaignId, `/spells/${enc(key)}`), { label, data })).data;
}

export async function deleteSpell(campaignId: string, key: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/spells/${enc(key)}`));
}

export async function getItemData(campaignId: string): Promise<Record<string, ItemTemplateData>> {
    return (await api.get(campaignPath(campaignId, '/item-data'))).data;
}

export async function getItemOverrides(campaignId: string): Promise<Record<string, ItemTemplateData>> {
    return (await api.get(campaignPath(campaignId, '/item-overrides'))).data;
}

export async function saveItemOverride(campaignId: string, recipeId: string, data: ItemTemplateData): Promise<void> {
    await api.put(campaignPath(campaignId, `/item-overrides/${enc(recipeId)}`), { data });
}

export async function deleteItemOverride(campaignId: string, recipeId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/item-overrides/${enc(recipeId)}`));
}

export async function equipItem(campaignId: string, itemId: string, slot: string | null): Promise<EquippedItem[]> {
    return (await api.post(campaignPath(campaignId, `/inventory/items/${enc(itemId)}/equip`), { slot })).data;
}

/** Systemwerte aller Items eines Grimoires (eine Fassung je Item, gilt für jede Vorlage). */
export async function getGrimoireItemData(grimoireId: string): Promise<Record<string, ItemTemplateData>> {
    return (await api.get(grimoirePath(grimoireId, '/item-data'))).data;
}

export async function saveGrimoireItemData(grimoireId: string, recipeId: string, data: ItemTemplateData): Promise<void> {
    await api.put(grimoirePath(grimoireId, `/recipes/${enc(recipeId)}/item-data`), { data });
}

export async function deleteGrimoireItemData(grimoireId: string, recipeId: string): Promise<void> {
    await api.delete(grimoirePath(grimoireId, `/recipes/${enc(recipeId)}/item-data`));
}

// ============================================================================= Item-Pakete

/** Mitgelieferte Item-Pakete (Kopfdaten). */
export async function getItemPackages(): Promise<ItemPackageSummary[]> {
    return (await api.get('/item-packages')).data;
}

/** Ein mitgeliefertes Item-Paket vollständig (für die Vorschau). */
export async function getItemPackage(key: string): Promise<ItemPackage> {
    return (await api.get(`/item-packages/${encodeURIComponent(key)}`)).data;
}

/** Importiert ein mitgeliefertes (`packageKey`) oder hochgeladenes Paket (`package`) in ein Grimoire. */
export async function importItemPackage(
    grimoireId: string,
    input: { packageKey?: string; package?: unknown; rarityMap: Record<string, string | null>; categoryMap: Record<string, string | null>; itemKeys?: string[] },
): Promise<ItemPackageImportResult> {
    return (await api.post(grimoirePath(grimoireId, '/item-packages/import'), input)).data;
}

// ============================================================================= Karten

/** Karten der Kampagne inkl. hervorgehobener Karte und erlaubter Spieler-Stempel. */
export async function getMaps(campaignId: string): Promise<MapsResponse> {
    return (await api.get(campaignPath(campaignId, '/maps'))).data;
}

/** Kartenbild in Originalgröße hochladen (nur DM); die `uploadId` gehört danach zu `createMap` oder `updateMap`. */
export async function uploadMapImage(campaignId: string, file: File, onProgress: (percent: number) => void): Promise<{ uploadId: string; width: number; height: number }> {
    return (await api.post(campaignPath(campaignId, '/maps/upload'), file, {
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        onUploadProgress: event => { if (event.total) onProgress(Math.round(event.loaded / event.total * 100)); },
    })).data;
}

/** Karte anlegen (nur DM): Bild als Original (`uploadId`) oder Data-URI. */
export async function createMap(campaignId: string, input: { name: string; image?: string; uploadId?: string; hidden?: boolean; fog?: boolean; stampSize?: number | null; questBoardIds?: string[] }): Promise<MapInfo> {
    return (await api.post(campaignPath(campaignId, '/maps'), input)).data;
}

/** Karte ändern (nur DM): Name, Bild (Data-URI), verborgen, Reihenfolge, Stempelgröße, verknüpfte Questbretter (ersetzt alle). */
export async function updateMap(campaignId: string, mapId: string, input: { name?: string; image?: string; uploadId?: string; hidden?: boolean; locked?: boolean; fog?: boolean; fogStyle?: FogStyle; sortOrder?: number; stampSize?: number | null; questBoardIds?: string[]; vision?: MapVision }): Promise<MapInfo> {
    return (await api.patch(campaignPath(campaignId, `/maps/${enc(mapId)}`), input)).data;
}

/** Karteneditor: Maßstab, Raster und Wände (nur der DM). */
export async function getMapScene(campaignId: string, mapId: string): Promise<MapScene> {
    return (await api.get(campaignPath(campaignId, `/maps/${enc(mapId)}/scene`))).data;
}

export async function saveMapScene(campaignId: string, mapId: string, scene: MapScene): Promise<MapScene> {
    return (await api.put(campaignPath(campaignId, `/maps/${enc(mapId)}/scene`), scene)).data;
}

// ----------------------------------------------------------------------------- Soundboard & Geräuschquellen (nur DM schreibt)

/** Stand mit Empfangszeit, damit der Browser seine Uhr an die Server-Zeit (`now`) angleichen kann. */
export type SoundStateWithClock = SoundState & { receivedAt: number };

export async function getSounds(campaignId: string): Promise<SoundStateWithClock> {
    const data: SoundState = (await api.get(campaignPath(campaignId, '/sounds'))).data;
    return { ...data, receivedAt: Date.now() };
}

export async function uploadSound(campaignId: string, input: { name: string; file: string; durationMs?: number | null; loop?: boolean }): Promise<SoundState> {
    return (await api.post(campaignPath(campaignId, '/sounds'), input)).data;
}

export async function updateSound(campaignId: string, soundId: string, input: { name?: string; volume?: number; loop?: boolean }): Promise<SoundState> {
    return (await api.patch(campaignPath(campaignId, `/sounds/${enc(soundId)}`), input)).data;
}

export async function deleteSound(campaignId: string, soundId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/sounds/${enc(soundId)}`));
}

export async function playSound(campaignId: string, soundId: string, input: { volume?: number; loop?: boolean } = {}): Promise<SoundState> {
    return (await api.post(campaignPath(campaignId, `/sounds/${enc(soundId)}/play`), input)).data;
}

export async function stopSounds(campaignId: string, input: { playbackId?: string; all?: boolean } = {}): Promise<SoundState> {
    return (await api.post(campaignPath(campaignId, '/sounds/stop'), input)).data;
}

export interface SoundEmitterInput { soundId?: string; x?: number; y?: number; label?: string | null; radius?: number; volume?: number; loop?: boolean; playing?: boolean }

export async function createSoundEmitter(campaignId: string, mapId: string, input: SoundEmitterInput & { soundId: string; x: number; y: number }): Promise<SoundState> {
    return (await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/sound-emitters`), input)).data;
}

export async function updateSoundEmitter(campaignId: string, mapId: string, emitterId: string, input: SoundEmitterInput): Promise<SoundState> {
    return (await api.patch(campaignPath(campaignId, `/maps/${enc(mapId)}/sound-emitters/${enc(emitterId)}`), input)).data;
}

export async function deleteSoundEmitter(campaignId: string, mapId: string, emitterId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/maps/${enc(mapId)}/sound-emitters/${enc(emitterId)}`));
}

// ----------------------------------------------------------------------------- Monstersammlung (nur DM)

export async function getCreatures(campaignId: string): Promise<CreatureSummary[]> {
    return (await api.get(campaignPath(campaignId, '/creatures'))).data;
}

export async function getCreature(campaignId: string, creatureId: string): Promise<Creature> {
    return (await api.get(campaignPath(campaignId, `/creatures/${enc(creatureId)}`))).data;
}

export async function createCreature(campaignId: string, input: CreatureInput): Promise<Creature> {
    return (await api.post(campaignPath(campaignId, '/creatures'), input)).data;
}

export async function updateCreature(campaignId: string, creatureId: string, input: CreatureInput): Promise<Creature> {
    return (await api.put(campaignPath(campaignId, `/creatures/${enc(creatureId)}`), input)).data;
}

export async function deleteCreature(campaignId: string, creatureId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/creatures/${enc(creatureId)}`));
}

/** Eintrag des Bestiariums in die Sammlung kopieren. */
export async function createCreatureFromMonster(campaignId: string, monsterId: string): Promise<Creature> {
    return (await api.post(campaignPath(campaignId, '/creatures/from-monster'), { monsterId })).data;
}

/** Mitgelieferte Monster-Pakete (Kopfdaten). */
export async function getCreaturePackages(): Promise<CreaturePackageSummary[]> {
    return (await api.get('/creature-packages')).data;
}

/** Monster eines Pakets, ohne Wertekästen. */
export async function getCreaturePackage(key: string): Promise<CreaturePackageContent> {
    return (await api.get(`/creature-packages/${enc(key)}`)).data;
}

/** Wertekasten eines Monsters aus einem Paket (Vorschau). */
export async function getPackageCreature(key: string, creatureKey: string): Promise<CreatureValues> {
    return (await api.get(`/creature-packages/${enc(key)}/creatures/${enc(creatureKey)}`)).data;
}

export async function importCreaturePackage(campaignId: string, packageKey: string, creatureKeys: string[]): Promise<CreatureImportResult> {
    return (await api.post(campaignPath(campaignId, '/creatures/import'), { packageKey, creatureKeys })).data;
}

/** Den Spielern bekannt machen: Eintrag im Bestiarium nur mit Name und Bild. */
export async function revealCreature(campaignId: string, creatureId: string, include: CreatureRevealInclude): Promise<{ monsterId: string; name: string }> {
    return (await api.post(campaignPath(campaignId, `/creatures/${enc(creatureId)}/reveal`), { include })).data;
}

// ----------------------------------------------------------------------------- Kampf (Antwort immer der ganze Stand für den Betrachter)

export async function getCombat(campaignId: string): Promise<CombatState> {
    return (await api.get(campaignPath(campaignId, '/combat'))).data;
}

export async function startCombat(campaignId: string, input: CombatStartInput): Promise<CombatState> {
    return (await api.post(campaignPath(campaignId, '/combat'), input)).data;
}

export async function addCombatParticipants(campaignId: string, participants: CombatParticipantInput[], rollHitPoints = false): Promise<CombatState> {
    return (await api.post(campaignPath(campaignId, '/combat/participants'), { participants, rollHitPoints })).data;
}

export async function updateCombatParticipant(campaignId: string, participantId: string, input: CombatParticipantUpdate): Promise<CombatState> {
    return (await api.patch(campaignPath(campaignId, `/combat/participants/${enc(participantId)}`), input)).data;
}

export async function removeCombatParticipant(campaignId: string, participantId: string): Promise<CombatState> {
    return (await api.delete(campaignPath(campaignId, `/combat/participants/${enc(participantId)}`))).data;
}

/** Initiative würfeln: Spieler einmal für sich, der DM für jeden (auch neu). */
export async function rollCombatInitiative(campaignId: string, participantId: string): Promise<CombatState> {
    return (await api.post(campaignPath(campaignId, `/combat/participants/${enc(participantId)}/roll`))).data;
}

export async function beginCombat(campaignId: string): Promise<CombatState> {
    return (await api.post(campaignPath(campaignId, '/combat/begin'))).data;
}

/** Aktion abhaken oder den gemessenen Weg zurücksetzen. */
export async function spendCombatAction(campaignId: string, participantId: string, input: CombatSpendInput): Promise<CombatState> {
    return (await api.patch(campaignPath(campaignId, `/combat/participants/${enc(participantId)}/turn`), input)).data;
}

export async function moveCombatTurn(campaignId: string, input: CombatTurnInput): Promise<CombatState> {
    return (await api.post(campaignPath(campaignId, '/combat/turn'), input)).data;
}

export async function endCombat(campaignId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, '/combat'));
}

export async function deleteMap(campaignId: string, mapId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/maps/${enc(mapId)}`));
}

/** Wer gerade eine andere Karte offen hat, wechselt auf diese (nur DM); liefert die Namen der Mitgenommenen. */
export async function bringPlayersToMap(campaignId: string, mapId: string): Promise<string[]> {
    return (await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/bring`))).data.players;
}

/** Stempel, die Spieler setzen dürfen (nur DM). */
export async function updateMapSettings(campaignId: string, input: { playerStamps?: MapStamp[] }): Promise<MapsResponse> {
    return (await api.patch(campaignPath(campaignId, '/maps/settings'), input)).data;
}

/** Kriegsnebel einer Karte (nur DM). */
export async function getMapFog(campaignId: string, mapId: string): Promise<MapFog> {
    return (await api.get(campaignPath(campaignId, `/maps/${enc(mapId)}/fog`))).data;
}

/** Nebel malen, wegwischen oder die ganze Karte füllen (nur DM). Antwort: neuer Stand. */
export async function paintMapFog(campaignId: string, mapId: string, input: MapFogInput): Promise<MapFog> {
    return (await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/fog`), input)).data;
}

export async function getMapMarkers(campaignId: string, mapId: string): Promise<MapMarker[]> {
    return (await api.get(campaignPath(campaignId, `/maps/${enc(mapId)}/markers`))).data;
}

export async function createMapMarker(campaignId: string, mapId: string, input: MapMarkerInput): Promise<MapMarker> {
    return (await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/markers`), input)).data;
}

export async function updateMapMarker(campaignId: string, mapId: string, markerId: string, input: MapMarkerUpdate): Promise<MapMarker> {
    return (await api.patch(campaignPath(campaignId, `/maps/${enc(mapId)}/markers/${enc(markerId)}`), input)).data;
}

export async function deleteMapMarker(campaignId: string, mapId: string, markerId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/maps/${enc(mapId)}/markers/${enc(markerId)}`));
}

/** Zeichnungen (Freihand-Striche) einer Karte. */
export async function getMapStrokes(campaignId: string, mapId: string): Promise<MapStroke[]> {
    return (await api.get(campaignPath(campaignId, `/maps/${enc(mapId)}/strokes`))).data;
}

export async function createMapStroke(campaignId: string, mapId: string, input: MapStrokeInput): Promise<MapStroke> {
    return (await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/strokes`), input)).data;
}

/** Striche entfernen (jedes Mitglied, auch fremde). */
/** Fläche verschieben (`points`) oder sperren/entsperren (`locked`). */
export async function updateMapStroke(campaignId: string, mapId: string, strokeId: string, input: MapStrokeUpdate): Promise<MapStroke> {
    return (await api.patch(campaignPath(campaignId, `/maps/${enc(mapId)}/strokes/${enc(strokeId)}`), input)).data;
}

export async function eraseMapStrokes(campaignId: string, mapId: string, ids: string[]): Promise<void> {
    await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/strokes/erase`), { ids });
}

/** Alle Zeichnungen der Karte löschen (nur DM). */
export async function clearMapStrokes(campaignId: string, mapId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/maps/${enc(mapId)}/strokes`));
}

/** Lebenszeichen: welche Karte gerade offen ist (null = keine). */
/** Eigenen Ort für die Live-Verbindung melden (Präsenz, nur im Arbeitsspeicher des Servers). */
// ----------------------------------------------------------------------------- Dokumente der Spieler (Reiter „Chronik“)

export async function getDocuments(campaignId: string): Promise<CampaignDocument[]> {
    return (await api.get(campaignPath(campaignId, '/documents'))).data;
}

/** Eigene private Notiz (wird beim ersten Abruf angelegt; nur Spieler). */
export async function getPrivateDocument(campaignId: string): Promise<CampaignDocument> {
    return (await api.get(campaignPath(campaignId, '/documents/private'))).data;
}

export async function getDocument(campaignId: string, docId: string): Promise<CampaignDocument> {
    return (await api.get(campaignPath(campaignId, `/documents/${enc(docId)}`))).data;
}

export async function createDocument(campaignId: string, input: { title: string; dmVisible: boolean }): Promise<CampaignDocument> {
    return (await api.post(campaignPath(campaignId, '/documents'), input)).data;
}

export async function updateDocument(campaignId: string, docId: string, input: { title?: string; dmVisible?: boolean }): Promise<CampaignDocument> {
    return (await api.patch(campaignPath(campaignId, `/documents/${enc(docId)}`), input)).data;
}

export async function deleteDocument(campaignId: string, docId: string): Promise<void> {
    await api.delete(campaignPath(campaignId, `/documents/${enc(docId)}`));
}

export async function syncDocument(campaignId: string, docId: string, input: DocumentSyncInput): Promise<DocumentSyncResponse> {
    return (await api.post(campaignPath(campaignId, `/documents/${enc(docId)}/sync`), input)).data;
}

export async function sendDocumentAwareness(campaignId: string, docId: string, input: { generation: number; client: number; state: Record<string, unknown> | null }): Promise<void> {
    await api.post(campaignPath(campaignId, `/documents/${enc(docId)}/awareness`), input);
}

export async function getDocumentVersions(campaignId: string, docId: string): Promise<DocumentVersion[]> {
    return (await api.get(campaignPath(campaignId, `/documents/${enc(docId)}/versions`))).data;
}

export async function getDocumentVersion(campaignId: string, docId: string, versionId: string): Promise<DocumentVersionState> {
    return (await api.get(campaignPath(campaignId, `/documents/${enc(docId)}/versions/${enc(versionId)}`))).data;
}

export async function restoreDocumentVersion(campaignId: string, docId: string, versionId: string): Promise<CampaignDocument> {
    return (await api.post(campaignPath(campaignId, `/documents/${enc(docId)}/versions/${enc(versionId)}/restore`))).data;
}

/** Verweise für den Betrachter auflösen (Spieler per Username). */
export async function resolveRefs(campaignId: string, refs: { type: string; id: string }[]): Promise<import('@tavern/shared').ResolvedRef[]> {
    return (await api.post(campaignPath(campaignId, '/refs/resolve'), { refs })).data;
}

export async function reportLivePresence(campaignId: string, connectionId: string, where: LivePresenceWhere): Promise<void> {
    await api.put(campaignPath(campaignId, '/live/presence'), { connectionId, where });
}

/** Wer gerade online ist (Spieler sehen nur die Karte anderer, der DM auch Reiter/Bogen/Buch). */
export async function getLivePresence(campaignId: string): Promise<LivePresenceEntry[]> {
    return (await api.get(campaignPath(campaignId, '/live/presence'))).data;
}

/** Zwischenstand beim Ziehen einer Markierung an die anderen weiterreichen (wird nicht gespeichert). */
export async function sendMarkerDrag(campaignId: string, mapId: string, markerId: string, body: { connectionId: string; at?: number; x: number; y: number; end?: boolean; others?: { markerId: string; x: number; y: number }[] }): Promise<void> {
    await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/markers/${enc(markerId)}/drag`), body);
}

/** Eigene Auswahl einer Markierung melden (null = keine); nur live an die anderen (kleines Bild am Token). */
export async function sendMarkerSelect(campaignId: string, mapId: string, body: { connectionId: string; markerId: string | null; markerIds?: string[] }): Promise<void> {
    await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/select`), body);
}

/** Türen einer Karte (Spieler: nur sichtbare, keine geheimen). */
export async function getMapDoors(campaignId: string, mapId: string): Promise<MapDoor[]> {
    return (await api.get(campaignPath(campaignId, `/maps/${enc(mapId)}/doors`))).data;
}

/** Tür öffnen/schließen (Spieler in Reichweite der eigenen Figur), DM auch verschließen/geheim. */
export async function setMapDoor(campaignId: string, mapId: string, wallId: string, body: { state: MapDoorState; secret?: boolean }): Promise<MapDoor> {
    return (await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/doors/${enc(wallId)}`), body)).data;
}

/** Lichtquellen einer Karte und ihr Lichtbild (nur DM). */
export async function getMapLighting(campaignId: string, mapId: string): Promise<MapLighting> {
    return (await api.get(campaignPath(campaignId, `/maps/${enc(mapId)}/lighting`))).data;
}

/** Lichtquelle setzen oder ändern (nur DM). */
export async function putMapLight(campaignId: string, mapId: string, lightId: string, body: MapLightInput): Promise<MapLighting> {
    return (await api.put(campaignPath(campaignId, `/maps/${enc(mapId)}/lights/${enc(lightId)}`), body)).data;
}

/** Lichtquelle entfernen (nur DM). */
export async function deleteMapLight(campaignId: string, mapId: string, lightId: string): Promise<MapLighting> {
    return (await api.delete(campaignPath(campaignId, `/maps/${enc(mapId)}/lights/${enc(lightId)}`))).data;
}

/** Mit einer Spielerfigur durch ein Fenster oder über eine Halbwand spähen (null = beenden). */
export async function peekMarker(campaignId: string, mapId: string, markerId: string, wallId: string | null): Promise<MapMarker> {
    return (await api.post(campaignPath(campaignId, `/maps/${enc(mapId)}/markers/${enc(markerId)}/peek`), { wallId })).data;
}

/** Sichtflächen der Spielerfiguren (nur DM). */
export async function getMapVision(campaignId: string, mapId: string): Promise<MapVisionInfo> {
    return (await api.get(campaignPath(campaignId, `/maps/${enc(mapId)}/vision`))).data;
}
