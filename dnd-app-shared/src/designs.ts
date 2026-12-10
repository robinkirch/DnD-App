/** Aussehen der Kampagnenseiten (Kulisse und Farbe). Jeder wählt es je Kampagne selbst, unabhängig von der Klasse des Charakters. */
export const CAMPAIGN_DESIGNS = ['tavern', 'barbar', 'bard', 'druid', 'warlock', 'fighter', 'cleric', 'wizard', 'monk', 'paladin', 'rogue', 'ranger', 'sorcerer'] as const;
export type CampaignDesign = (typeof CAMPAIGN_DESIGNS)[number];

/** Gespeicherter Wert → gültiges Design (nicht gewählt oder unbekannt = Taverne). */
export const campaignDesign = (value: unknown): CampaignDesign =>
    CAMPAIGN_DESIGNS.includes(value as CampaignDesign) ? (value as CampaignDesign) : 'tavern';
