/**
 * Übergangsbild für Monster ohne eigenes Bild: Symbol aus dem Katalog der Kartensymbole (`public/map-icons/<key>.svg` im Frontend),
 * abgeleitet aus Name und Art (Deutsch und Englisch). So bekommen auch schon importierte und eingefügte Monster eins.
 * Reihenfolge zählt: das Genauere zuerst (ein Minotaurus-Skelett ist ein Skelett).
 */
const NAME_RULES: [RegExp, string][] = [
    [/skelett|skeleton/, 'skeleton'],
    [/zombie/, 'shambling-zombie'],
    [/vampir/, 'vampire-dracula'],
    [/geisternaga|wächternaga|naga/, 'rattlesnake'],
    [/höllenhund|hell ?hound|todeshund|death dog|flimmerhund|blink dog/, 'wolf-head'],
    [/lich\b|mumienfürst|mummy lord|nekromant|necromancer/, 'skull-staff'],
    [/geist|ghost|gespenst|spect(er|re)|todesalb|wraith|schatten|shadow|irrlicht|will.o|banshee|unsichtbar|invisible/, 'ghost'],
    [/mumie|mummy|ghul|ghoul|gruftschrecken|ghast|grabunhold|wight|klauen|crawling claw/, 'death-skull'],
    [/wolfsspinne|spinne|spider|ettercap/, 'spider-face'],
    [/drider/, 'hanging-spider'],
    [/skorpion|scorpion/, 'scorpion'],
    [/schlange|snake|couatl|wurm\b|worm\b|medusa|hundertfüßer|centipede|remorhaz|salamander|yuan.?ti/, 'rattlesnake'],
    [/wyvern|roch\b|\broc\b/, 'wyvern'],
    [/hydra/, 'hydra'],
    [/wyrmling|pseudodra/, 'dragon-head'],
    [/drache|dragon|drake/, 'dragon-breath'],
    [/kobold/, 'dragon-head'],
    [/fledermaus|fledermäuse|\bbats?\b|mantler|cloaker|dunkelmantel|darkmantle|stirge/, 'bat'],
    [/kraken|krake\b|oktopus|octopus|chuul|aboleth|otyugh|roper|\bgrick/, 'kraken-tentacle'],
    [/werwolf|werewolf|wolf|wölfe|wolves|worg|mastiff|schakal|jackal|hyäne|hyena|gnoll|\bhund|hund\b|\bdog\b|\bhound|\bfuchs|\bfox\b/, 'wolf-head'],
    [/eulenbär|owlbear|werbär|werebear|bär\b|\bbear/, 'bear-face'],
    [/(?<!nil)pferd(?!chen)|horse(?!\w)|schlachtross|pony|maultier|\bmule|einhorn|unicorn|pegasus|nachtmahr|nightmare|zentaur|centaur|\besel\b|donkey|\breiter\b|cavalry/, 'horse-head'],
    [/minotaur|gorgon|\brind\b|ochse|\bcow\b|\box\b/, 'cow'],
    [/schwein|\bpig\b/, 'meat'],
    [/ziege|\bgoat|schaf|sheep|satyr/, 'sheep'],
    [/mimic|mimik/, 'mimic-chest'],
    [/pilz|fungus|myconid/, 'mushrooms'],
    [/baumhirte|treant|erweckter baum|awakened tree/, 'oak'],
    [/hobgoblin|grottenschrat|bugbear|\borks?\b|\borcs?\b/, 'orc-head'],
    [/goblin/, 'goblin-head'],
    [/troll/, 'troll'],
    [/oger|\bogre|\bettin|riese\b|\bgiant$|zyklop|cyclops|\boni\b/, 'ogre'],
    [/feuerelementar|fire elemental|magmin|magma|azer/, 'flame'],
    [/luftelementar|air elemental|staubmephit|dust mephit|dampfmephit|steam mephit/, 'tornado'],
    [/wasserelementar|water elemental|meervolk|merfolk/, 'wave-crest'],
    [/erdelementar|earth elemental|steingolem|stone golem|xorn|gargyl|gargoyle|lehmgolem|clay golem/, 'stone-wall'],
    [/eismephit|ice mephit/, 'snowflake-1'],
    [/dschinn|djinn|ifrit|efreet/, 'djinn'],
    [/schwert(?!wal)|sword/, 'ancient-sword'],
    [/rüstung|armor|schildwächter|shield guardian|eisengolem|iron golem/, 'elf-helmet'],
    [/sphinx/, 'pentacle'],
    [/hexenmeister|warlock/, 'pentacle'],
    [/vettel|\bhag\b|hexe|witch/, 'cowled'],
    [/piratenkapitän|pirate captain|\bpirat/, 'pirate-captain'],
    [/bandit|räuber|schläger|\btough|\bthug|dieb\b|thief/, 'bandit'],
    [/assassin|spion|\bspy\b|doppelgänger/, 'hooded-assassin'],
    [/wahrsager|diviner/, 'crystal-ball'],
    [/erzmagier|archmage|magier|\bmage\b|zauber|wizard|druid|beschwörer|verzauberer|hervorrufer|illusionist|conjurer|enchanter|evoker|transmuter|abjurer/, 'wizard-face'],
    [/\bwirt\b|innkeeper|schank|barkeep/, 'beer-stein'],
    [/schmied|\bsmith/, 'anvil'],
    [/händler|merchant/, 'two-coins'],
    [/seemann|sailor|matrose/, 'anchor'],
    [/fuhrmann|carter/, 'old-wagon'],
    [/bergarbeiter|\bminer\b/, 'mine-wagon'],
    [/holzfäller|woodcutter/, 'battle-axe'],
    [/jäger|hunter|bogenschütze|archer|armbrust|crossbow/, 'bow-arrow'],
    [/schreiber|gelehrt|scholar/, 'scroll-unfurled'],
    [/kräuter|heiler|herbalist|healer/, 'health-potion'],
    [/\bbarde\b|\bbard\b/, 'hunting-horn'],
    [/draufgänger|swashbuckler/, 'crossed-swords'],
    [/offizier|officer/, 'vertical-banner'],
    [/kultist|cultist/, 'cultist'],
    [/priester|priest|akolyth|acolyte|mönch|monk/, 'holy-symbol'],
    [/adlig|\bnoble|könig|\bking\b/, 'king'],
    [/ritter|knight/, 'knight-banner'],
    [/späher|\bscout/, 'hooded-figure'],
    [/gemeiner|commoner|bauer|farmer|bürger/, 'farmer'],
    [/zwerg|dwarf/, 'dwarf-face'],
    [/krieger|warrior|wache|\bguard|soldat|soldier|gladiator|berserker|veteran|hauptmann|captain|champion|kriegsherr|warlord|söldner|mercenary|feldwebel|sergeant/, 'swordman'],
];
/** Nach der Art im Wertekasten („Großer Untoter, neutral böse“, „Medium Beast“). */
const KIND_RULES: [RegExp, string][] = [
    [/drache|dragon/, 'dragon-head'],
    [/untot|undead/, 'death-skull'],
    [/teufel|dämon|unhold|fiend|devil|demon/, 'devil-mask'],
    [/\btiere?\b|\bbeasts?\b/, 'paw-print'],
    [/aberration/, 'all-seeing-eye'],
    [/himmlisch|celestial/, 'angel-wings'],
    [/elementar|elemental/, 'fire'],
    [/feenwesen|\bfee\b|\bfey\b/, 'sparkles'],
    [/pflanze|plant/, 'venus-flytrap'],
    [/konstrukt|construct/, 'anvil'],
    [/schlick|schleim|ooze/, 'poison-bottle'],
    [/riese|giant/, 'ogre'],
    [/monstrosität|monstrosity/, 'broken-skull'],
    [/humanoid/, 'hooded-figure'],
];

export function creatureIcon(name: string | null | undefined, kind?: string | null): string | null {
    const find = (rules: [RegExp, string][], text: string) => rules.find(([pattern]) => pattern.test(text))?.[1] ?? null;
    return find(NAME_RULES, (name ?? '').toLowerCase()) ?? find(KIND_RULES, (kind ?? '').toLowerCase());
}

/**
 * Dasselbe für die Spieler: Trägt die Figur einen anderen Namen als das Monster, zählt nur dieser – das Symbol darf nicht verraten,
 * was sich hinter der „Vermummten Gestalt“ verbirgt.
 */
export function creatureIconForPlayers(label: string | null | undefined, creature: { name: string; kind: string | null } | null | undefined): string | null {
    const shown = (label ?? '').trim().toLowerCase();
    const open = !!creature && shown.startsWith(creature.name.trim().toLowerCase());
    return creatureIcon(label, open ? creature.kind : null);
}
