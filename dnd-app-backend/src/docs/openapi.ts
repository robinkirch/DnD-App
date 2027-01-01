import { extendZodWithOpenApi, OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import * as shared from '@tavern/shared/schemas';
import { config } from '../config';

/**
 * OpenAPI-Dokumentation, erzeugt aus den zod-Schemas in `@tavern/shared/schemas`.
 * Die Routen registrieren sich selbst über `documentedRouter()` (src/http/documentedRouter.ts),
 * dadurch können Doku und Implementierung nicht auseinanderlaufen.
 */

// Beide zod-Instanzen (Shared-Paket und Backend) um `.openapi()` erweitern.
extendZodWithOpenApi(shared.z);
extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();

registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'Token aus POST /auth/login bzw. PATCH /me',
});

/**
 * Schema neu aus seiner Definition bauen. zod 4 kopiert Methoden beim Erzeugen auf jede Instanz –
 * die Shared-Schemas entstehen beim Import, also vor `extendZodWithOpenApi`, und hätten sonst kein `.openapi()`.
 * (zod-to-openapi macht intern dasselbe: `new this.constructor(this._def)`.)
 */
const withOpenApi = <T extends z.ZodTypeAny>(schema: T): T => new (schema as any).constructor((schema as any)._def);

/** Benannte Komponenten (erscheinen unter "Schemas" in Swagger UI). */
const named = <T extends z.ZodTypeAny>(name: string, schema: T): T => registry.register(name, withOpenApi(schema) as any) as unknown as T;

export const schemas = {
    ApiError: named('ApiError', shared.apiErrorSchema),
    UserProfile: named('UserProfile', shared.userProfileSchema),
    LoginResponse: named('LoginResponse', shared.loginResponseSchema),
    UpdateProfileResponse: named('UpdateProfileResponse', shared.updateProfileResponseSchema),
    CharacterData: named('CharacterData', shared.characterDataSchema),
    StorageStats: named('StorageStats', shared.storageStatsSchema),
    Onboarding: named('Onboarding', shared.onboardingSchema),
    Recovery: named('Recovery', shared.recoverySchema),
    ChangePasswordResponse: named('ChangePasswordResponse', shared.changePasswordResponseSchema),
    TemporaryPassword: named('TemporaryPassword', shared.temporaryPasswordResponseSchema),
    CampaignRecoveryList: named('CampaignRecoveryList', shared.campaignRecoveryListSchema),
    Campaign: named('Campaign', shared.campaignSchema),
    CampaignInvite: named('CampaignInvite', shared.campaignInviteSchema),
    CampaignInviteState: named('CampaignInviteState', shared.campaignInviteStateSchema),
    InvitePreview: named('InvitePreview', shared.invitePreviewSchema),
    InviteAccepted: named('InviteAccepted', shared.inviteAcceptedSchema),
    Grimoire: named('Grimoire', shared.grimoireSchema),
    GrimoireSummary: named('GrimoireSummary', shared.grimoireSummarySchema),
    Recipe: named('Recipe', shared.recipeResponseSchema),
    Category: named('Category', shared.categoryResponseSchema),
    Rarity: named('Rarity', shared.rarityResponseSchema),
    DamageType: named('DamageType', shared.damageTypeSchema),
    Monster: named('Monster', shared.monsterResponseSchema),
    Note: named('Note', shared.noteResponseSchema),
    QuestBoard: named('QuestBoard', shared.questBoardResponseSchema),
    Quest: named('Quest', shared.questResponseSchema),
    Session: named('Session', shared.sessionResponseSchema),
    SessionWithDetails: named('SessionWithDetails', shared.sessionWithDetailsSchema),
    SessionNote: named('SessionNote', shared.sessionNoteResponseSchema),
    SessionLog: named('SessionLog', shared.sessionLogSchema),
    InventoryItem: named('InventoryItem', shared.inventoryItemResponseSchema),
    Money: named('Money', shared.moneyResponseSchema),
    Capacity: named('Capacity', shared.capacityResponseSchema),
    FormerPlayer: named('FormerPlayer', shared.formerPlayerSchema),
    ItemId: named('ItemId', shared.itemIdResponseSchema),
    MoveResult: named('MoveResult', shared.moveResultSchema),
    SplitResult: named('SplitResult', shared.splitResultSchema),
    InventoryTarget: named('InventoryTarget', shared.inventoryTargetSchema),
    TemplateSummary: named('TemplateSummary', shared.templateSummarySchema),
    TemplateDetail: named('TemplateDetail', shared.templateDetailSchema),
    TemplateIssue: named('TemplateIssue', shared.templateIssueSchema),
    TemplateVersion: named('TemplateVersion', shared.templateVersionSchema),
    CampaignTemplate: named('CampaignTemplate', shared.campaignTemplateSchema),
    Character: named('Character', shared.characterResponseSchema),
    CharacterImport: named('CharacterImport', shared.characterImportResponseSchema),
    EquippedItem: named('EquippedItem', shared.equippedItemSchema),
    Roll: named('Roll', shared.rollResponseSchema),
    RollFeed: named('RollFeed', shared.rollFeedResponseSchema),
    RollAnimation: named('RollAnimation', shared.rollAnimationResponseSchema),
    ProgressionState: named('ProgressionState', shared.progressionStateSchema),
    Spell: named('Spell', shared.spellSchema),
    SpellImportResult: named('SpellImportResult', shared.spellImportResultSchema),
    ItemTemplateData: named('ItemTemplateData', shared.itemTemplateDataSchema),
    ItemTemplateDataMap: named('ItemTemplateDataMap', shared.itemTemplateDataMapSchema),
    ItemPackageSummary: named('ItemPackageSummary', shared.itemPackageSummarySchema),
    ItemPackage: named('ItemPackage', shared.itemPackageSchema),
    ItemPackageImportResult: named('ItemPackageImportResult', shared.itemPackageImportResultSchema),
    MapUpload: named('MapUpload', shared.mapUploadResponseSchema),
    MapInfo: named('MapInfo', shared.mapResponseSchema),
    MapBring: named('MapBring', shared.mapBringResponseSchema),
    MapsResponse: named('MapsResponse', shared.mapsResponseSchema),
    MapMarker: named('MapMarker', shared.mapMarkerResponseSchema),
    MapFog: named('MapFog', shared.mapFogResponseSchema),
    MapVision: named('MapVision', shared.mapVisionResponseSchema),
    MapStroke: named('MapStroke', shared.mapStrokeResponseSchema),
    MapDoor: named('MapDoor', shared.mapDoorResponseSchema),
    MapLighting: named('MapLighting', shared.mapLightingResponseSchema),
    MapScene: named('MapScene', shared.mapSceneSchema),
    SoundState: named('SoundState', shared.soundStateSchema),
    CombatState: named('CombatState', shared.combatStateSchema),
    CreatureSummary: named('CreatureSummary', shared.creatureSummarySchema),
    Creature: named('Creature', shared.creatureResponseSchema),
    CreatureValues: named('CreatureValues', shared.creatureValuesSchema),
    CreaturePackageSummary: named('CreaturePackageSummary', shared.creaturePackageSummarySchema),
    CreaturePackageContent: named('CreaturePackageContent', shared.creaturePackageContentSchema),
    CreatureImportResult: named('CreatureImportResult', shared.creatureImportResultSchema),
    CreatureRevealed: named('CreatureRevealed', shared.creatureRevealResponseSchema),
    LivePresence: named('LivePresence', shared.livePresenceResponseSchema),
    CampaignDocument: named('CampaignDocument', shared.documentResponseSchema),
    DocumentVersion: named('DocumentVersion', shared.documentVersionSchema),
    DocumentVersionState: named('DocumentVersionState', shared.documentVersionStateSchema),
    DocumentSyncResponse: named('DocumentSyncResponse', shared.documentSyncResponseSchema),
    ResolvedRef: named('ResolvedRef', shared.resolvedRefSchema),
};

/** Erzeugt das OpenAPI-Dokument (3.1). */
export function generateOpenApiDocument() {
    const generator = new OpenApiGeneratorV31(registry.definitions);
    return generator.generateDocument({
        openapi: '3.1.0',
        info: {
            title: `${config.appName} API`,
            version: process.env.npm_package_version ?? require('../../package.json').version,
            description: [
                'REST-API von Tavern Keeper. Alle Pfade relativ zu `/api`.',
                '',
                '- **Auth:** `Authorization: Bearer <token>` (außer `/auth/*`, `/health`, `/images/*`). Ungültiges/abgelaufenes Token → 401.',
                '- **Fehler:** immer `{ error, requestId }` (Schema `ApiError`).',
                '- **DM:** Der DM einer Kampagne ist ihr Ersteller (`dmUsername`). Die globale Rolle `dm` erlaubt nur das Anlegen von Kampagnen und Grimoires.',
                '- **Bilder:** Bildfelder (`image`, `avatar`, `characterImage`, `creator.image`) sind signierte URLs auf Dateien (WebP, gültig 24–48 h, ohne Token abrufbar). `&size=thumb` an die URL hängen = kleine Vorschau. Beim Speichern: Data-URI = neues Bild, URL/fehlt = unverändert, null = entfernen.',
                '- **Rezept-Rechte:** Spieler erhalten Rezepte gefiltert (`permissionLevel`; `none` fehlt, `partial` ohne Beschreibung/Zutaten).',
                '- **Spielvorlagen:** `/templates` (Builder), Kampagne: `/campaigns/:id/template`, Charaktere, Würfe (Server würfelt), Fortschritt. Rechenregeln: Engine in `@tavern/shared`.',
                '- Änderungen für das Frontend: `CHANGELOG.md` im Backend-Repo.',
            ].join('\n'),
        },
        servers: [{ url: '/api' }],
    });
}
