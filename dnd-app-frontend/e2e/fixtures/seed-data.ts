/**
 * Testdaten für die E2E-Tests. Aufbau angelehnt an die echten Grimoire-Daten
 * (gleiche Kategorien/Seltenheiten, Tränke und Schriftrollen aus Zutaten, Essen, Rucksack, Schlüssel).
 * Feste IDs, damit Tests gezielt darauf zugreifen können.
 */

export const PASSWORD = 'e2e-Passwort-123';

export const USERS = {
    dm: { username: 'e2e-dm', role: 'dm' },
    dm2: { username: 'e2e-dm2', role: 'dm' },
    anna: { username: 'e2e-anna', role: 'player' },
    ben: { username: 'e2e-ben', role: 'player' },
    /** Ohne Kampagne; für Username-/Passwortänderung (verändert seinen Login). */
    carl: { username: 'e2e-carl', role: 'player' },
} as const;

/** DMs müssen die E-Mail-Wiederherstellung nutzen; der Seed bestätigt die Adressen über den Postausgang. */
export const emailOf = (username: string) => `${username}@example.test`;
export type UserKey = keyof typeof USERS;

export const CATEGORIES = {
    alchemie: { id: 'cat-alchemie', name: 'Alchemie', order: 0 },
    erz: { id: 'cat-erz-edelstein', name: 'Erz/Edelstein', order: 0 },
    essen: { id: 'cat-essen', name: 'Essen', order: 0 },
    gegenstand: { id: 'cat-gegenstand', name: 'Gegenstand', order: 0 },
    komponente: { id: 'cat-komponente', name: 'Komponente', order: 1 },
    natur: { id: 'cat-natur-pflanze', name: 'Natur/Pflanze', order: 0 },
    pfeil: { id: 'cat-pfeil', name: 'Pfeil', order: 0 },
    relikt: { id: 'cat-relikt', name: 'Relikt', order: 0 },
    rezept: { id: 'cat-rezept', name: 'Rezept', order: 1 },
    schriftrolle: { id: 'cat-schriftrolle', name: 'Schriftrolle', order: 0 },
    trank: { id: 'cat-trank', name: 'Trank', order: 0 },
} as const;

export const RARITIES = {
    gewoehnlich: { id: 'rarity-gewoehnlich', name: 'Gewöhnlich', color: '#6b7280' },
    ungewoehnlich: { id: 'rarity-ungewoehnlich', name: 'Ungewöhnlich', color: '#16a34a' },
    selten: { id: 'rarity-selten', name: 'Selten', color: '#2563eb' },
    episch: { id: 'rarity-episch', name: 'Episch', color: '#9333ea' },
    legendaer: { id: 'rarity-legendaer', name: 'Legendär', color: '#c026d3' },
    mythisch: { id: 'rarity-mythisch', name: 'Mythisch', color: '#db2777' },
    goettlich: { id: 'rarity-goettlich', name: 'Göttlich', color: '#ca8a04' },
} as const;

/** Kleines PNG (16×16) als Data-URI – alle echten Rezepte haben ein Bild. */
export const TINY_PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAGUlEQVQokWPYYqNBEmIY1WAzGkpbhmvSAABoMxgQ99kRwAAAAABJRU5ErkJggg==';

type Seed = {
    id: string;
    name: string;
    description: string;
    secretDescription?: string;
    rarityId: string;
    categoryIds: string[];
    aliases?: string;
    value?: string;
    isFood?: boolean;
    isBackpack?: boolean;
    metadata?: Record<string, unknown>;
    components?: { recipeId: string; quantity: number }[];
    image?: string;
};

const C = CATEGORIES;
const R = RARITIES;

export const RECIPES = {
    quellwasser: {
        id: 'e2e-quellwasser', name: 'Quellwasser', rarityId: R.gewoehnlich.id, categoryIds: [C.komponente.id],
        description: 'Klares Wasser aus einer Bergquelle. Grundlage vieler alchemistischer Tränke.', aliases: 'Wasser, Basis', image: 'TINY',
    },
    mondkraut: {
        id: 'e2e-mondkraut', name: 'Mondkraut', rarityId: R.ungewoehnlich.id, categoryIds: [C.komponente.id, C.natur.id],
        description: 'Ein silbrig schimmerndes Kraut, das nur bei Vollmond gepflückt werden kann.', aliases: 'Kraut, Silber, Nacht',
    },
    diamantstaub: {
        id: 'e2e-diamantstaub', name: 'Diamantstaub', rarityId: R.selten.id, categoryIds: [C.komponente.id, C.erz.id],
        description: 'Fein gemahlener Diamant. Teuer, aber unverzichtbar für Schutztränke.', value: '50', aliases: 'Edelstein, Härte',
    },
    feuerbluete: {
        id: 'e2e-feuerbluete', name: 'Feuerblüte', rarityId: R.ungewoehnlich.id, categoryIds: [C.komponente.id, C.natur.id],
        description: 'Eine rote Blüte, deren Blätter sich warm anfühlen.', aliases: 'Feuer, Blume, Hitze',
    },
    pergament: {
        id: 'e2e-pergament', name: 'Pergament', rarityId: R.gewoehnlich.id, categoryIds: [C.komponente.id, C.gegenstand.id],
        description: 'Ein unbeschriebenes Blatt aus gegerbter Tierhaut.', aliases: 'Papier, Rolle',
    },
    tinte: {
        id: 'e2e-tinte', name: 'Arkane Tinte', rarityId: R.ungewoehnlich.id, categoryIds: [C.komponente.id, C.alchemie.id],
        description: 'Tiefblaue Tinte mit gelöstem Mondsilber.', aliases: 'Tinte, Schreiben',
    },
    honig: {
        id: 'e2e-honig', name: 'Honig', rarityId: R.gewoehnlich.id, categoryIds: [C.komponente.id, C.natur.id],
        description: 'Honig wirkt reinigend und heilend. Bei Einnahme heilt Honig 1d4+2 Lebenspunkte.',
        isFood: true, metadata: { isFood: true, food: '3' }, aliases: 'Süß, Heilung',
    },
    omelett: {
        id: 'e2e-omelett', name: 'Omelett', rarityId: R.gewoehnlich.id, categoryIds: [C.essen.id, C.rezept.id],
        description: 'Eine sättigende Mahlzeit für unterwegs.', isFood: true, metadata: { isFood: true, food: '10' }, aliases: 'Essen, Ei',
    },
    tasche: {
        id: 'e2e-magische-tasche', name: 'Kleine Magische Tasche', rarityId: R.selten.id, categoryIds: [C.rezept.id, C.gegenstand.id],
        description: 'Ein handtellergroßer Beutel aus tiefblauem Samt, innen deutlich größer als außen.',
        value: '100', isBackpack: true, metadata: { slots: 2, carryWeight: 10 }, aliases: 'Beutel, Tasche',
    },
    schluessel: {
        id: 'e2e-kellerschluessel', name: 'Alter Kellerschlüssel', rarityId: R.gewoehnlich.id, categoryIds: [C.relikt.id],
        description: 'Ein rostiger Schlüssel mit eingraviertem Wappen.', metadata: { isKey: true }, aliases: 'Schlüssel, Keller',
    },
    steinhaut: {
        id: 'e2e-trank-steinhaut', name: 'Trank der Steinhaut', rarityId: R.gewoehnlich.id, categoryIds: [C.rezept.id, C.trank.id],
        description: 'Ein staubig erscheinender Trank mit feinen Partikeln, der dem Trinker die Härte von Stein verleiht.',
        secretDescription: 'Der Diamant zerbricht bei der Herstellung. Die Reste befinden sich im Trank.',
        aliases: 'Hart, Schutz, Verstärkung', image: 'TINY',
        components: [
            { recipeId: 'e2e-quellwasser', quantity: 1 },
            { recipeId: 'e2e-diamantstaub', quantity: 1 },
            { recipeId: 'e2e-mondkraut', quantity: 2 },
        ],
    },
    feuerresistenz: {
        id: 'e2e-trank-feuerresistenz', name: 'Feuerresistenztrank', rarityId: R.ungewoehnlich.id, categoryIds: [C.rezept.id, C.trank.id],
        description: 'Ein rötlicher Trank, der leicht scharf und wärmend ist und vor extremer Hitze schützt.',
        secretDescription: 'Alchemie DC 14 – darunter wirkt er nur 4 Runden.',
        aliases: 'Flammen, Hitze, Wärme',
        components: [
            { recipeId: 'e2e-quellwasser', quantity: 1 },
            { recipeId: 'e2e-feuerbluete', quantity: 2 },
        ],
    },
    explosion: {
        id: 'e2e-schriftrolle-explosion', name: 'Schriftrolle der Explosion', rarityId: R.gewoehnlich.id, categoryIds: [C.rezept.id, C.schriftrolle.id],
        description: 'Ein rußgeschwärztes Pergament mit leuchtend roten Glyphen.',
        aliases: 'Boom, Feuer, Bombe',
        components: [
            { recipeId: 'e2e-pergament', quantity: 1 },
            { recipeId: 'e2e-tinte', quantity: 2 },
            { recipeId: 'e2e-feuerbluete', quantity: 1 },
        ],
    },
    glueck: {
        id: 'e2e-glueckstrank', name: 'Glückstrank', rarityId: R.episch.id, categoryIds: [C.rezept.id, C.trank.id],
        description: 'Ein goldener, glitzernder Trank, der das Schicksal zugunsten des Trinkers beeinflusst.',
        secretDescription: 'Alchemie DC 14 – darunter nur Glück +1 statt +2.',
        aliases: 'Felix, Schicksal',
        components: [
            { recipeId: 'e2e-quellwasser', quantity: 1 },
            { recipeId: 'e2e-honig', quantity: 0.5 },
        ],
    },
    pfeil: {
        id: 'e2e-gesegneter-pfeil', name: 'Gesegneter Pfeil', rarityId: R.ungewoehnlich.id, categoryIds: [C.pfeil.id, C.rezept.id],
        description: 'Ein Pfeil mit einer goldenen Aura, durchdrungen von göttlicher Magie.',
        secretDescription: 'Zieht sofort die Aufmerksamkeit der getroffenen Kreatur auf sich.',
        aliases: 'Heilig, Untot',
    },
} satisfies Record<string, Seed>;

/** Reihenfolge beim Anlegen: Zutaten vor den Rezepten, die sie verwenden. */
export const RECIPE_ORDER: (keyof typeof RECIPES)[] = [
    'quellwasser', 'mondkraut', 'diamantstaub', 'feuerbluete', 'pergament', 'tinte', 'honig',
    'omelett', 'tasche', 'schluessel', 'steinhaut', 'feuerresistenz', 'explosion', 'glueck', 'pfeil',
];

export const CAMPAIGN = {
    name: 'E2E Die verlorene Mine',
    description: 'Testkampagne für die E2E-Tests. Die Gruppe sucht eine verschollene Zwergenmine.',
    groupInventory: 'Pferdekutsche',
};

export const FOREIGN_CAMPAIGN = {
    name: 'E2E Fremde Kampagne',
    description: 'Gehört einem anderen DM. e2e-anna ist hier kein Mitglied.',
};

/** Rechte von e2e-ben: Tränke nur teilweise, Schriftrollen gar nicht. e2e-anna: alles. */
export const BEN_PERMISSIONS = {
    categories: {
        [CATEGORIES.trank.id]: 'partial',
        [CATEGORIES.schriftrolle.id]: 'none',
    },
    recipes: {},
    canEditTracking: false,
    canEditBestiary: false,
} as const;

/** Startinventar von e2e-anna (vom DM vergeben). Reicht für den Trank der Steinhaut, nicht für Feuerresistenz. */
export const ANNA_ITEMS: { recipe: keyof typeof RECIPES; quantity: number }[] = [
    { recipe: 'quellwasser', quantity: 3 },
    { recipe: 'diamantstaub', quantity: 1 },
    { recipe: 'mondkraut', quantity: 4 },
    { recipe: 'feuerbluete', quantity: 1 },
    { recipe: 'honig', quantity: 2 },
    { recipe: 'omelett', quantity: 1 },
    { recipe: 'tasche', quantity: 1 },
    { recipe: 'schluessel', quantity: 1 },
];
