import React, { ChangeEvent, useEffect, useRef, useState } from 'react';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { Settings, CloudSun, Calendar, Box, Users, Info, AlertCircle, AlertTriangle, Save, X, PlusCircle, Trash2, Upload, ScrollText, Weight, PanelsTopLeft } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CampaignPlayers } from '@/components/campaign/campaign-players';
import { PlayerPasswordReset } from "@/components/account/player-password-reset";
import { cn } from "@/lib/utils";
import { Campaign, Grimoire, PredefinedWeatherCondition, TimeOfDay, User, UserCampaignInventory, PlayerPermissions as PlayerPermissionsData } from '@/lib/types';
import { campaignDmUsername, sanitizeTabSettings, type TabSettings, emptyPlayerPermissions, inventoryRuleOf, labelText, MAX_AMMO_SLOTS, MAX_CARRY_WEIGHT, MAX_PLAYER_INVENTORY_SIZE } from '@tavern/shared';
import { TemplateSettingsPanel } from '@/components/character/character-dialogs';
import { TabVisibilitySettings } from './tab-visibility-settings';
import { Checkbox } from '../ui/checkbox';
import { useI18n } from '@/context/i18n-context';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { InlineUserPermissions } from '../InlineUserPermissions';
import { RecipePermissionSection } from './recipe-permission-wizard';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { toast } from '@/hooks/use-toast';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import Image from 'next/image';
import { useCampaignTemplate, useGrimoire } from '@/lib/queries';
import { BagSettings } from './bag-settings';
import { EquipSlotSettings } from './equip-slot-settings';

const regionWeatherConditionSchema = z.object({
    conditionId: z.string().min(1, 'Please select a condition'),
    probability: z.number().min(0).max(100),
});

const predefinedWeatherConditionSchema = z.object({
    id: z.string().default(() => Math.random().toString(36).substring(2, 9)),
    name: z.string().min(1, 'Condition name is required.'),
});

const weatherRegionSchema = z.object({
    id: z.string().default(() => Math.random().toString(36).substring(2, 9)),
    name: z.string().min(1, 'Region name is required.'),
    conditions: z.array(regionWeatherConditionSchema),
});


// Wie `playerPermissionsSchema` aus @tavern/shared/schemas – hier mit der zod-Kopie des Frontends,
// denn z.record() erkennt Schemas einer anderen zod-Instanz nicht.
const PermissionLevelSchema = z.enum(['full', 'partial', 'none']);
const playerPermissionsSchema = z.object({
    categories: z.record(z.string(), PermissionLevelSchema).default({}),
    recipes: z.record(z.string(), PermissionLevelSchema).default({}),
    canEditTracking: z.boolean().default(false),
    canEditBestiary: z.boolean().default(false),
});

/** Inventargröße pro Spieler: leer = Standardgröße der Kampagne (wird als `inventorySettings.playerSizes` gespeichert). */
const UserInventoryDetailsSchema = z.object({
    maxSize: z.preprocess(v => (v === '' || v === undefined ? null : v), z.coerce.number().int().min(1).max(MAX_PLAYER_INVENTORY_SIZE).nullable()).optional(),
}).optional();

const additionalInventorySchema = z.object({
    name: z.string().min(1, 'Name is required'),
    size: z.coerce.number().min(1, 'Size must be at least 1'),
    // items: z.array().optional(), //inventoryitemsschema
});

/** Tragegewicht: leer oder 0 = keins (dann gelten die Plätze). */
const carryWeightField = z.preprocess(v => (v === undefined || v === null || v === '' || Number(v) === 0 ? undefined : v), z.coerce.number().positive().max(MAX_CARRY_WEIGHT).optional());

const formSchema = z.object({
    name: z.string().min(1, 'Campaign name is required.'),
    description: z.string().optional(),
    grimoireId: z.string().nullable(),
    image: z.string().nullable(),
    /** username → Rechte (ein Feld, siehe InlineUserPermissions) */
    userPermissions: z.record(z.string(), playerPermissionsSchema).optional(),
    userInventories: z.record(z.string(), UserInventoryDetailsSchema).optional(),
    // Inventar-Einstellungen
    inventoryType: z.enum(['free', 'limited']),
    defaultInventorySize: z.coerce.number().min(0).optional(),
    additionalInventories: z.array(additionalInventorySchema).default([]),
    // Munition („Köcher“): Name und Standard-Plätze aus der Spielvorlage; hier Kategorien und Abweichungen je Spieler
    ammoCategoryIds: z.array(z.string()).default([]),
    // Leer = Standard der Vorlage, 0 = keine Plätze
    ammoSlots: z.record(z.string(), z.preprocess(v => (v === undefined || v === null || v === '' ? undefined : v), z.coerce.number().int().min(0).max(MAX_AMMO_SLOTS).optional())).default({}),
    // Gewichtsmodus (Spielvorlage): Standard-Tragegewicht und Abweichungen je Spieler (leer = Standard)
    backpack: z.boolean().default(true),
    weightMode: z.boolean().default(false),
    weightDefault: carryWeightField,
    playerWeights: z.record(z.string(), carryWeightField).default({}),
    // Beutel im Hauptinventar (null = Standard-Beutel), Abweichungen je Spieler; bereinigt der Server
    bags: z.array(z.any()).nullable().default(null),
    equipSlots: z.record(z.string(), z.any()).default({}),
    playerBags: z.record(z.string(), z.any()).default({}),
    // Kalender-Einstellungen
    daysPerMonth: z.coerce.number().min(1),
    monthsPerYear: z.coerce.number().min(1),
    yearName: z.string(),
    tracking: z.object({
        currentDate:  z.object({
            day: z.coerce.number().min(1),
            month: z.coerce.number().min(1),
            year: z.coerce.number().min(1),
        }),
        currentTimeOfDay: z.string().optional(),
        currentRegionId: z.string().nullable().optional(),
        currentWeather: z.string().nullable().optional(),
    }),
    // Wetter-Einstellungen
    predefinedConditions: z.array(predefinedWeatherConditionSchema),
    weatherRegions: z.array(weatherRegionSchema),
    // Reiter für Spieler (TabSettings aus @tavern/shared, wird beim Speichern bereinigt)
    tabSettings: z.custom<TabSettings>(v => !!v && typeof v === 'object').default({}),
    // Tracking-Sichtbarkeit
    visibility: z.object({
        showDate: z.boolean(),
        showTimeOfDay: z.boolean(),
        showWeather: z.boolean(),
        showRegion: z.boolean(),
    }),
});

type FormInput = z.input<typeof formSchema>;
type FormData = z.output<typeof formSchema>;

import type { CampaignUpdateData } from '@/lib/types';
export type { CampaignUpdateData };

interface EditCampaignDialogProps {
    campaign: Campaign | null;
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    onSave: (id: string, data: any) => Promise<void>;
}

export function EditCampaignModernDialog({ campaign, isOpen, onOpenChange, onSave }: EditCampaignDialogProps) {
    const { t } = useI18n();
    const [activeTab, setActiveTab] = useState("general");

    const form = useForm<FormInput, any, FormData>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            name: '',
            predefinedConditions: [],
            weatherRegions: [],
            visibility: { showDate: true, showTimeOfDay: true, showWeather: true, showRegion: true },
            tracking: { currentDate: { day: 1, month: 1, year: 1 } }
        }
    });

    const { control, watch, setValue, handleSubmit, reset, formState: { errors, dirtyFields } } = form;
    const grimoireId = watch('grimoireId');

    const campaignToFormData = (c: Campaign): Partial<FormData> => {
        return {
            name: c.name || '',
            description: c.description || '',
            grimoireId: c.grimoireId || "null",
            image: c.image || null,
            userPermissions: c.userPermissions || {},
            userInventories: Object.fromEntries(Object.entries(c.inventorySettings?.playerSizes ?? {}).map(([name, size]) => [name, { maxSize: size }])),
            inventoryType: c.inventorySettings?.type || 'free',
            defaultInventorySize: c.inventorySettings?.defaultSize || 0,
            additionalInventories: c.inventorySettings?.additionalInventories || [],
            ammoCategoryIds: c.inventorySettings?.ammo?.categoryIds ?? [],
            ammoSlots: c.inventorySettings?.ammo?.slots ?? {},
            backpack: c.inventorySettings?.backpack !== false,
            weightMode: false,
            weightDefault: c.inventorySettings?.weightDefault,
            playerWeights: c.inventorySettings?.playerWeights ?? {},
            bags: c.inventorySettings?.bags ?? null,
            equipSlots: c.inventorySettings?.equipSlots ?? {},
            playerBags: c.inventorySettings?.playerBags ?? {},
            daysPerMonth: c.calendarSettings?.daysPerMonth || 30,
            monthsPerYear: c.calendarSettings?.monthsPerYear || 12,
            yearName: c.calendarSettings?.yearName || '',
            tracking: {
                currentDate: c.tracking?.currentDate || { day: 1, month: 1, year: 1 },
                currentTimeOfDay: c.tracking?.currentTimeOfDay || 'morning',
                currentRegionId: c.tracking?.currentRegionId || null,
                currentWeather: c.tracking?.currentWeather || null,
            },
            predefinedConditions: c.weatherSettings?.predefinedConditions || [],
            weatherRegions: c.weatherSettings?.regions || [],
            visibility: c.tracking?.visibility || {
                showDate: true, showTimeOfDay: true, showWeather: true, showRegion: true
            },
            tabSettings: c.tabSettings ?? {},
        };
    };

    useEffect(() => {
        if (campaign && isOpen) {
            reset(campaignToFormData(campaign));
        }
        // Nur beim Öffnen: Lädt die Kampagne währenddessen neu (Tab-Wechsel, Spieler entfernt), bleiben Eingaben erhalten
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [campaign?.id, isOpen, reset]);

    // Inventar-Regel der Spielvorlage (Plätze oder Gewicht) – steuert, welche Inventar-Felder sichtbar sind
    const campaignTemplate = useCampaignTemplate(campaign?.id ?? '', isOpen && !!campaign?.id);
    const inventoryRule = inventoryRuleOf(campaignTemplate.data?.template);
    useEffect(() => {
        setValue('weightMode', inventoryRule.mode === 'weight', { shouldDirty: false });
    }, [inventoryRule.mode, setValue, isOpen]);

    // Gewähltes Grimoire (für Kategorien in den Rechten); "null" = keins verknüpft
    const selectedGrimoireId = grimoireId && grimoireId !== 'null' ? grimoireId : null;
    const currentGrimoire: Grimoire | null = useGrimoire(selectedGrimoireId, isOpen).data ?? null;

    // Aktuelle Spieler (ohne DM); Anzeige mit Charaktername, falls bekannt
    const formPlayers = (campaign?.invitedUsernames ?? [])
        .filter(u => u.username !== campaignDmUsername(campaign!))
        .map(u => ({ username: u.username, label: u.characterName || u.username }));

    // Hilfsfunktion zur Statuserkennung in der Sidebar
    const getTabStatus = (fields: string[]) => {
        const hasError = fields.some(field => {
            const error = field.split('.').reduce((o: any, i) => o?.[i], errors);
            return !!error;
        });
        const isDirty = fields.some(field => {
            const dirty = field.split('.').reduce((o: any, i) => o?.[i], dirtyFields);
            return !!dirty;
        });

        if (hasError) return <AlertCircle className="h-4 w-4 text-destructive animate-pulse" />;
        if (isDirty) return <AlertTriangle className="h-4 w-4 text-yellow-500" />;
        return null;
    };

    const onSubmit = async (values: FormData) => {
        if (!campaign) return;

        const invitedUsernames = campaign.invitedUsernames.map(u => u.username);

        const allCurrentUsers = new Set([campaign.creatorUsername, ...invitedUsernames]);
        const formPermissions = values.userPermissions || {};
        const formInventories = values.userInventories || {};

        // Rechte für jeden eingeladenen Spieler (ohne DM) – auch neue Spieler bekommen einen vollständigen Eintrag.
        const dm = campaignDmUsername(campaign);
        const updatedPermissions: Record<string, PlayerPermissionsData> = {};
        for (const username of invitedUsernames) {
            if (username === dm) continue;
            updatedPermissions[username] = { ...emptyPlayerPermissions(), ...formPermissions[username] };
        }

        // Inventargröße pro Spieler (nur aktuelle Spieler, leer = Standard)
        const playerSizes: Record<string, number> = {};
        for (const [name, details] of Object.entries(formInventories)) {
            const size = Number(details?.maxSize);
            if (allCurrentUsers.has(name) && name !== dm && Number.isInteger(size) && size > 0) playerSizes[name] = size;
        }

        const updateData: CampaignUpdateData = {
            name: values.name,
            description: values.description || '',
            grimoireId: values.grimoireId === "null" ? null : values.grimoireId,
            image: values.image,
            userPermissions: updatedPermissions,
            inventorySettings: {
                type: values.inventoryType,
                defaultSize: values.inventoryType === 'limited' ? values.defaultInventorySize : undefined,
                additionalInventories: values.additionalInventories,
                playerSizes: values.inventoryType === 'limited' && Object.keys(playerSizes).length > 0 ? playerSizes : undefined,
                // Ohne Kategorie kein Munitionsbereich; Plätze nur für aktuelle Spieler
                // Gewichtsmodus: Standard und Abweichungen je Spieler (nur aktuelle Spieler); bleiben auch im Platzmodus erhalten
                weightDefault: values.weightDefault,
                backpack: values.backpack ? undefined : false,
                playerWeights: Object.fromEntries(Object.entries(values.playerWeights).filter(([name, n]) => invitedUsernames.includes(name) && name !== dm && typeof n === 'number')) as Record<string, number>,
                bags: values.bags ?? undefined,
                equipSlots: Object.keys(values.equipSlots ?? {}).length > 0 ? values.equipSlots : undefined,
                playerBags: Object.fromEntries(Object.entries(values.playerBags).filter(([name]) => invitedUsernames.includes(name) && name !== dm)),
                ammo: values.ammoCategoryIds.length > 0 ? {
                    categoryIds: values.ammoCategoryIds,
                    slots: Object.fromEntries(Object.entries(values.ammoSlots).filter(([name, n]) => invitedUsernames.includes(name) && name !== dm && typeof n === 'number')) as Record<string, number>,
                } : undefined,
            },
            calendarSettings: {
                daysPerMonth: values.daysPerMonth,
                monthsPerYear: values.monthsPerYear,
                yearName: values.yearName,
            },
            weatherSettings: {
                predefinedConditions: values.predefinedConditions,
                regions: values.weatherRegions,
            },
            tracking: {
                currentDate: values.tracking.currentDate,
                currentTimeOfDay: (values.tracking.currentTimeOfDay || 'morning') as TimeOfDay,
                currentRegionId: values.tracking.currentRegionId || null,
                currentWeather: values.tracking.currentWeather || null,
                visibility: values.visibility
            },
            // Reiter je Spieler (nur mit Grimoire gespeichert; nur aktuelle Spieler)
            tabSettings: campaign.grimoireId ? sanitizeTabSettings(values.tabSettings, invitedUsernames.filter(name => name !== dm)) : undefined,
        };

        try {
            await onSave(campaign.id, updateData);
            onOpenChange(false);
        } catch (error) {
            toast({
                title: t('Error'),
                description: t('Failed to save the campaign settings.'),
                variant: 'destructive'
            });
        }
    };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl h-[85vh] flex flex-col p-0">
        <DialogHeader className="p-6 border-b">
          <DialogTitle className="flex items-center gap-2 text-2xl">
            <Settings className="h-6 w-6" />
            {t("Edit Campaign")}: {campaign?.name}
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col flex-grow overflow-hidden">

            <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-grow overflow-hidden">
              <TabsList className="flex flex-col h-full w-64 bg-muted/30 rounded-none border-r p-2 justify-start space-y-1">
                <NavTrigger
                  value="general"
                  icon={<Info className="h-4 w-4" />}
                  label={t("General & Appearance")}
                  status={getTabStatus(['name', 'description', 'image'])}
                />
                <NavTrigger
                  value="players"
                  icon={<Users className="h-4 w-4" />}
                  label={t("Grimoire & Players")}
                  status={getTabStatus(['userPermissions'])}
                />
                <NavTrigger
                  value="template"
                  icon={<ScrollText className="h-4 w-4" />}
                  label={t("Game template")}
                  status={campaignTemplate.data && campaignTemplate.data.latestVersion !== null && campaignTemplate.data.latestVersion > campaignTemplate.data.version
                    ? <span className="h-2 w-2 rounded-full bg-amber-500" aria-label={t('Update available')} /> : null}
                  testId="settings-tab-template"
                />
                <NavTrigger
                  value="inventory"
                  icon={<Box className="h-4 w-4" />}
                  label={t("Inventory Settings")}
                  status={getTabStatus(['inventoryType', 'defaultInventorySize', 'ammoCategoryIds', 'ammoSlots', 'weightDefault', 'playerWeights', 'backpack', 'bags', 'playerBags', 'equipSlots'])}
                />
                <NavTrigger
                  value="calendar"
                  icon={<Calendar className="h-4 w-4" />}
                  label={t("Calendar Settings")}
                  status={getTabStatus(['daysPerMonth', 'monthsPerYear', 'tracking'])}
                />
                <NavTrigger
                  value="weather"
                  icon={<CloudSun className="h-4 w-4" />}
                  label={t("Weather Settings")}
                  status={getTabStatus(['predefinedConditions', 'weatherRegions'])}
                />
                <NavTrigger
                  value="tabs"
                  icon={<PanelsTopLeft className="h-4 w-4" />}
                  label={t("Sections for players")}
                  status={getTabStatus(['tabSettings'])}
                  testId="settings-tab-sections"
                />
                <NavTrigger
                  value="visibility"
                  icon={<Settings className="h-4 w-4" />}
                  label={t("DM Tracking Visibility")}
                  status={getTabStatus(['visibility'])}
                />
              </TabsList>

              <div className="flex-grow overflow-y-auto p-6">
                <TabsContent value="general" className="m-0 mt-0">
                  <GeneralSettings control={control} setValue={setValue} />
                </TabsContent>
                <TabsContent value="players" className="m-0 mt-0">
                  <PlayerPermissions form={form} campaign={campaign} currentGrimoire={currentGrimoire}/>
                </TabsContent>
                <TabsContent value="template" className="m-0 mt-0">
                  {campaign?.grimoireId && campaignTemplate.data
                    ? <TemplateSettingsPanel campaignId={campaign.id} info={campaignTemplate.data} />
                    : <p className="text-sm text-muted-foreground">{campaign?.grimoireId ? t('Loading data...') : t('Character sheets need a linked grimoire.')}</p>}
                </TabsContent>
                <TabsContent value="inventory" className="m-0 mt-0">
                  <InventorySettings control={control} watch={watch} grimoire={currentGrimoire} players={formPlayers} campaignId={campaign?.id} />
                </TabsContent>
                <TabsContent value="calendar" className="m-0 mt-0">
                  <CalendarSettings control={control} />
                </TabsContent>
                <TabsContent value="weather" className="m-0 mt-0">
                  <WeatherSettings form={form} watch={watch} />
                </TabsContent>
                <TabsContent value="tabs" className="m-0 mt-0">
                  <TabVisibilitySettings
                    campaign={campaign}
                    players={formPlayers}
                    value={(watch('tabSettings') ?? {}) as TabSettings}
                    onChange={next => setValue('tabSettings', next, { shouldDirty: true })}
                  />
                </TabsContent>
                <TabsContent value="visibility" className="m-0 mt-0">
                  <VisibilitySettings control={control} />
                </TabsContent>
              </div>
            </Tabs>

            <DialogFooter className="p-4 border-t bg-background">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} className="gap-2">
                <X className="h-4 w-4" /> {t("Cancel")}
              </Button>
              <Button type="submit" className="gap-2 bg-primary">
                <Save className="h-4 w-4" /> {t("Save Changes")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Sub-Komponente für die Navigation-Buttons (Modular & sauber)
 */
function NavTrigger({ value, icon, label, status, testId }: { value: string, icon: React.ReactNode, label: string, status: React.ReactNode, testId?: string }) {
  return (
    <TabsTrigger
      value={value}
      data-testid={testId}
      className={cn(
        "w-full justify-start gap-3 px-3 py-2.5 transition-all",
        "data-[state=active]:bg-background data-[state=active]:shadow-sm"
      )}
    >
      {icon}
      <span className="flex-grow text-left">{label}</span>
      {status}
    </TabsTrigger>
  );
}



export function GeneralSettings({ control, setValue }: { control: any, setValue: any }) {
    const { t } = useI18n();
    const [imagePreview, setImagePreview] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onloadend = () => {
                const result = reader.result as string;
                setValue('image', result);
                setImagePreview(result);
            };
            reader.readAsDataURL(file);
        }
    };

    return (
        <div className="space-y-4">
            <FormField
                control={control}
                name="name"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>{t("Campaign Name")}</FormLabel>
                        <FormControl><Input {...field} /></FormControl>
                        <FormMessage />
                    </FormItem>
                )}
            />
            <FormField
                control={control}
                name="description"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>{t("Description")}</FormLabel>
                        <FormControl><Textarea {...field} rows={15} /></FormControl>
                        <FormMessage />
                    </FormItem>
                )}
            />
           <FormField
                control={control}
                name="image"
                render={() => (
                    <FormItem>
                        <FormLabel>{t("Cover Image")}</FormLabel>
                        <div className="flex items-center space-x-4">
                            {imagePreview && (
                                <Image
                                    src={imagePreview}
                                    alt="Campaign Cover"
                                    width={100}
                                    height={100}
                                    className="rounded-lg object-cover w-[100px] h-[100px]"
                                />
                            )}
                            <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()} className="flex items-center">
                                <Upload className="h-4 w-4 mr-2" /> {t("Upload Image")}
                            </Button>
                            <input
                                type="file"
                                ref={fileInputRef}
                                accept="image/*"
                                onChange={handleImageChange}
                                className="hidden"
                            />
                        </div>
                        <FormMessage />
                    </FormItem>
                )}
            />
        </div>
    );
}

export function PlayerPermissions({ form, campaign, currentGrimoire }: { form: any, campaign: Campaign | null, currentGrimoire: Grimoire | null }) {
    const { t } = useI18n();
    if(campaign == null) return (<div>{t('Something went wrong during this action.')}</div>);

    // Der DM hat immer alle Rechte und wird nicht aufgeführt
    const dm = campaignDmUsername(campaign);
    const uniqueUsernames = campaign.invitedUsernames.map(u => u.username).filter(name => name !== dm);
    const characterOf = (name: string) => campaign.invitedUsernames?.find((p: any) => p?.username === name) as { characterName?: string | null } | undefined;

    return (
        <div className="space-y-6">
            <CampaignPlayers campaign={campaign} />
            <div className="space-y-4">
                <Label className="block text-lg font-medium mb-4">{t("Manage Player Permissions")}</Label>
                {uniqueUsernames.length === 0 && <p className="text-sm text-muted-foreground">{t('Invite players to manage their permissions.')}</p>}
                {uniqueUsernames.map((username) => (
                    <InlineUserPermissions
                        key={username}
                        username={username}
                        displayName={characterOf(username)?.characterName ?? undefined}
                        control={form.control}
                        campaign={campaign}
                        grimoire={currentGrimoire}
                    />
                ))}
                {currentGrimoire && uniqueUsernames.length > 0 && (
                    <RecipePermissionSection
                        control={form.control}
                        grimoire={currentGrimoire}
                        players={uniqueUsernames.map(name => ({ username: name, label: characterOf(name)?.characterName || name }))}
                    />
                )}
            </div>
            {campaign.id && <PlayerPasswordReset campaignId={campaign.id} />}
        </div>
    );
}

export function InventorySettings({ control, watch, grimoire, players, campaignId }: { control: any, watch: any, grimoire: Grimoire | null, players: { username: string; label: string }[], campaignId?: string }) {
  const { t, language } = useI18n();
  // Name und Standard-Plätze der Munition kommen aus der Spielvorlage der Kampagne
  const campaignTemplate = useCampaignTemplate(campaignId ?? '', !!campaignId);
  const templateAmmo = campaignTemplate.data?.template.ammo ?? null;
  const ammoDefault = Math.max(0, Number(templateAmmo?.defaultSlots ?? 0));
  const inventoryType = watch("inventoryType");
  // Gewichtsmodus aus der Vorlage: Tragegewicht zeigen; Platz-Felder nur, solange kein Standard-Tragegewicht gesetzt ist
  const inventoryRule = inventoryRuleOf(campaignTemplate.data?.template);
  const weightMode = inventoryRule.mode === 'weight';
  const unit = inventoryRule.unit ?? 'kg';
  const weightDefault = watch('weightDefault');
  const showSlots = !weightMode || !(Number(weightDefault) > 0);
  const ammoCategoryIds: string[] = watch('ammoCategoryIds') ?? [];

    const { fields: additionalInvFields, append: appendAdditionalInv, remove: removeAdditionalInv } = useFieldArray({
        control,
        name: 'additionalInventories'
    });

  return (
    <div className="space-y-4">
      <div className="rounded-md bg-muted/50 px-3 py-2 text-sm" data-testid="inventory-mode">
        {weightMode
          ? <><Weight className="inline h-4 w-4 mr-1" />{t('The game template limits inventories by weight ({{unit}}).', { unit })}</>
          : <><Box className="inline h-4 w-4 mr-1" />{t('The game template limits inventories by slots.')}</>}
      </div>
      {weightMode ? (
        <div className="space-y-4 rounded-lg border p-4" data-testid="weight-settings">
          <FormField control={control} name="weightDefault" render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Default carrying capacity ({{unit}})', { unit })}</FormLabel>
              <FormControl>
                <Input type="number" min={0} step="0.1" placeholder="0" data-testid="weight-default"
                  {...field} value={field.value ?? ''} onChange={e => field.onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
              </FormControl>
              <FormDescription>{t('Items beyond this weight become temporary. Empty or 0 = no weight limit, the inventory slots below apply.')}</FormDescription>
              <FormMessage />
            </FormItem>
          )} />
          <div className="space-y-2">
            <Label className="text-xs">{t('Deviating carrying capacity per player (empty = default)')}</Label>
            {players.length === 0 && <p className="text-sm text-muted-foreground italic">{t('No players invited yet.')}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {players.map(({ username: player, label }) => (
                <FormField key={player} control={control} name={`playerWeights.${player}`} render={({ field }) => (
                  <FormItem className="flex items-center justify-between gap-3 rounded-md border px-3 py-1.5 space-y-0">
                    <FormLabel className="text-sm font-normal truncate" title={player}>{label}</FormLabel>
                    <FormControl>
                      <Input type="number" min={0} step="0.1" className="w-24" data-testid={`weight-player-${player}`} placeholder={weightDefault ? String(weightDefault) : '0'}
                        {...field} value={field.value ?? ''} onChange={e => field.onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
                    </FormControl>
                  </FormItem>
                )} />
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {showSlots && (<>
      <FormField
        control={control}
        name="inventoryType"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t("Inventory Type")}</FormLabel>
            <Select onValueChange={field.onChange} defaultValue={field.value}>
              <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
              <SelectContent>
                <SelectItem value="free">{t("Free (Unlimited Slots)")}</SelectItem>
                <SelectItem value="limited">{t("Limited (Fixed Slots)")}</SelectItem>
              </SelectContent>
            </Select>
          </FormItem>
        )}
      />
      {inventoryType !== "free" && (
        <FormField
          control={control}
          name="defaultInventorySize"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("Default Player Inventory Slots")}</FormLabel>
              <FormControl>
                <Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 0)} />
              </FormControl>
            </FormItem>
          )}
        />
      )}
      </>)}

      <BagSettings control={control} grimoire={grimoire} weightMode={weightMode} unit={unit} />

      <EquipSlotSettings control={control} grimoire={grimoire} template={campaignTemplate.data?.template} />

      <FormField control={control} name="backpack" render={({ field }) => (
        <FormItem className="flex items-center justify-between gap-4 space-y-0 rounded-lg border p-4">
          <div>
            <FormLabel className="text-base">{t('Players can equip backpacks')}</FormLabel>
            <FormDescription>{t('A backpack adds slots or carrying capacity, set in the metadata of the recipe: "slots" and "carryWeight". When switched off, all worn backpacks go back into the inventory.')}</FormDescription>
          </div>
          <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} data-testid="backpack-enabled" /></FormControl>
        </FormItem>
      )} />

      <div className="space-y-4">
        <div className="flex justify-between items-center">
            <Label>{t("Additional Inventories (e.g. Party Stash)")}</Label>
            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => appendAdditionalInv({ name: '', size: 10 })}
            >
                <PlusCircle className="h-4 w-4 mr-2" />
                {t("Add Inventory")}
            </Button>
        </div>

        {additionalInvFields.map((field, index) => (
            <div key={field.id} className="flex gap-4 items-end p-3 border rounded-lg bg-muted/30">
                <FormField
                    control={control}
                    name={`additionalInventories.${index}.name`}
                    render={({ field }) => (
                        <FormItem className="flex-grow">
                            <FormLabel className="text-xs">{t("Inventory Name")}</FormLabel>
                            <FormControl><Input placeholder={t("e.g. Party Chest")} {...field} /></FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />
                <FormField
                    control={control}
                    name={`additionalInventories.${index}.size`}
                    render={({ field }) => (
                        <FormItem className="w-24">
                            <FormLabel className="text-xs">{t("Slots")}</FormLabel>
                            <FormControl><Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 0)}/></FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-destructive"
                    onClick={() => removeAdditionalInv(index)}
                >
                    <Trash2 className="h-4 w-4" />
                </Button>
            </div>
        ))}
        {additionalInvFields.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-2 italic">
                {t("No shared inventories defined.")}
            </p>
        )}
    </div>

      {/* Munition („Köcher“) */}
      <div className="space-y-4 rounded-lg border p-4" data-testid="ammo-settings">
        <div>
          <Label className="text-base">{t('Ammunition')}</Label>
          <p className="text-xs text-muted-foreground">{t('Items of the selected categories can be placed on separate slots below the inventory (e.g. arrows in a quiver). They do not count towards the inventory size.')}</p>
        </div>
        <div className="rounded-md bg-muted/50 px-3 py-2 text-sm" data-testid="ammo-from-template">
          {templateAmmo ? (
            <>
              <span className="font-medium">{labelText(templateAmmo.label, language) || t('Quiver')}</span>
              <span className="text-muted-foreground"> · {t('{{count}} slots per player by default', { count: String(ammoDefault) })} · {t('from the game template')}</span>
            </>
          ) : (
            <span className="text-muted-foreground">{t('The game template has no ammunition. Slots only via the values per player.')}</span>
          )}
        </div>
        <FormField control={control} name="ammoCategoryIds" render={({ field }) => (
          <FormItem>
            <FormLabel className="text-xs">{t('Allowed categories')}</FormLabel>
            {grimoire ? (
              <div className="flex flex-wrap gap-2">
                {grimoire.categories.map(category => {
                  const checked = (field.value ?? []).includes(category.id);
                  return (
                    <label key={category.id} className={`flex items-center gap-2 rounded-md border px-2 py-1 text-sm cursor-pointer ${checked ? 'border-primary bg-primary/10' : ''}`}>
                      <Checkbox checked={checked} data-testid={`ammo-category-${category.id}`}
                        onCheckedChange={value => field.onChange(value === true ? [...(field.value ?? []), category.id] : (field.value ?? []).filter((id: string) => id !== category.id))} />
                      {category.name}
                    </label>
                  );
                })}
              </div>
            ) : <p className="text-sm text-muted-foreground italic">{t('Link a grimoire to choose categories.')}</p>}
          </FormItem>
        )} />
        {ammoCategoryIds.length > 0 && (
          <div className="space-y-2">
            <Label className="text-xs">{t('Deviating slots per player (empty = template default, 0 = none)')}</Label>
            {players.length === 0 && <p className="text-sm text-muted-foreground italic">{t('No players invited yet.')}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {players.map(({ username: player, label }) => (
                <FormField key={player} control={control} name={`ammoSlots.${player}`} render={({ field }) => (
                  <FormItem className="flex items-center justify-between gap-3 rounded-md border px-3 py-1.5 space-y-0">
                    <FormLabel className="text-sm font-normal truncate" title={player}>{label}</FormLabel>
                    <FormControl>
                      <Input type="number" min={0} max={MAX_AMMO_SLOTS} className="w-20" data-testid={`ammo-slots-${player}`} placeholder={String(ammoDefault)}
                        {...field} value={field.value ?? ''} onChange={e => field.onChange(e.target.value === '' ? undefined : Math.max(0, Math.min(MAX_AMMO_SLOTS, parseInt(e.target.value, 10) || 0)))} />
                    </FormControl>
                  </FormItem>
                )} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function CalendarSettings({ control }: { control: any }) {
    const { t } = useI18n();
    return (
        <div className="grid grid-cols-2 gap-6">
            <FormField
                control={control}
                name="daysPerMonth"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>{t("Days per Month")}</FormLabel>
                        <FormControl><Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 1)} /></FormControl>
                    </FormItem>
                )}
            />
            <FormField
                control={control}
                name="monthsPerYear"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>{t("Months per Year")}</FormLabel>
                        <FormControl><Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 1)} /></FormControl>
                    </FormItem>
                )}
            />
            <div className="col-span-2">
                <FormField
                    control={control}
                    name="yearName"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>{t("Year")}</FormLabel>
                            <FormControl><Input {...field} /></FormControl>
                        </FormItem>
                    )}
                />
            </div>
            <CurrentDateFields control={control} />
        </div>
    );
}

/** Aktuelles Datum der Kampagne (wie im Tracker), Tag und Monat höchstens bis zur Länge aus dem Kalender. */
function CurrentDateFields({ control }: { control: any }) {
    const { t } = useI18n();
    const daysPerMonth = Number(useWatch({ control, name: 'daysPerMonth' })) || 1;
    const monthsPerYear = Number(useWatch({ control, name: 'monthsPerYear' })) || 1;
    const parts = [
        { key: 'day', label: t('Day'), max: daysPerMonth },
        { key: 'month', label: t('Month'), max: monthsPerYear },
        { key: 'year', label: t('Year'), max: undefined },
    ] as const;
    return (
        <fieldset className="col-span-2 space-y-2" data-testid="calendar-current-date">
            <legend className="text-sm font-medium">{t('Current Date')}</legend>
            <div className="grid grid-cols-3 gap-4">
                {parts.map(({ key, label, max }) => (
                    <FormField
                        key={key}
                        control={control}
                        name={`tracking.currentDate.${key}`}
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="text-xs text-muted-foreground">{label}</FormLabel>
                                <FormControl>
                                    <Input type="number" min={1} max={max} data-testid={`calendar-current-${key}`} {...field}
                                        onChange={e => {
                                            const n = parseInt(e.target.value, 10) || 1;
                                            field.onChange(Math.max(1, max ? Math.min(n, max) : n));
                                        }} />
                                </FormControl>
                            </FormItem>
                        )}
                    />
                ))}
            </div>
        </fieldset>
    );
}

export function WeatherSettings({ form, watch }: { form: any, watch: any }) {
  const { t } = useI18n();

  const { fields: conditions, append: addCond, remove: remCond } = useFieldArray({
    control: form.control,
    name: "predefinedConditions"
  });
  const { fields: regions, append: addReg, remove: remReg } = useFieldArray({
    control: form.control,
    name: "weatherRegions"
  });

  const WeatherRegionFields = ({ control, watch, regionIndex, removeRegion, predefinedConditions }: { control: any, watch: any, regionIndex: number, removeRegion: (index: number) => void, predefinedConditions: PredefinedWeatherCondition[] }) => {
      const { t } = useI18n();
      const { fields: conditionFields, append: appendCondition, remove: removeCondition } = useFieldArray({
          control,
          name: `weatherRegions.${regionIndex}.conditions`
      });

      // Verwende useWatch für die Conditions, um React-Rendering zu triggern
      const conditions = useWatch({
          control,
          name: `weatherRegions.${regionIndex}.conditions`,
          defaultValue: []
      });

      const totalProb = (conditions || []).reduce((acc: number, c: any) => acc + (c.probability || 0), 0);

      return (
          <div className="p-3 border rounded-md bg-background/50">
              <div className='flex justify-between items-start'>
                  <FormField control={control} name={`weatherRegions.${regionIndex}.name`} render={({ field }) => (
                      <FormItem className='flex-grow pr-4'>
                          <FormLabel>{t("Region Name")}</FormLabel>
                          <FormControl><Input {...field} /></FormControl>
                          <FormMessage />
                      </FormItem>
                  )} />
                  <Button type="button" variant="destructive" size="sm" className="mt-8" onClick={() => removeRegion(regionIndex)}><Trash2 className='h-4 w-4' /></Button>
              </div>

              <Label className="mt-4 mb-2 block">{t("Conditions")}</Label>
              {conditionFields.map((condition, conditionIndex) => (
                  <div key={condition.id} className="grid grid-cols-[2fr,1fr,auto] gap-2 items-center mb-2">
                      <FormField control={control} name={`weatherRegions.${regionIndex}.conditions.${conditionIndex}.conditionId`} render={({ field }) => (
                         <FormItem>
                              <Select onValueChange={field.onChange} value={field.value}>
                                  <FormControl>
                                      <SelectTrigger><SelectValue placeholder={t("Select...")} /></SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                      {predefinedConditions.map((pc) => (
                                          <SelectItem key={pc.id} value={pc.id}>{pc.name}</SelectItem>
                                      ))}
                                  </SelectContent>
                              </Select>
                              <FormMessage />
                          </FormItem>
                      )} />
                      <FormField control={control} name={`weatherRegions.${regionIndex}.conditions.${conditionIndex}.probability`} render={({ field }) => (
                          <FormItem><FormControl><Input type="number" placeholder="%" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 0)} /></FormControl><FormMessage /></FormItem>
                      )} />
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => removeCondition(conditionIndex)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
              ))}
              <div className="flex justify-between items-center mt-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => appendCondition({ conditionId: predefinedConditions[0]?.id || '', probability: 0 })}><PlusCircle className="mr-2 h-4 w-4" />{t("Add Condition")}</Button>
                  <div className={`text-sm ${totalProb !== 100 ? 'text-destructive' : 'text-green-600'}`}>{t("Total")}: {totalProb}%</div>
              </div>
          </div>
      );
  };

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <Label>{t("Predefined Weather Conditions")}</Label>
        {conditions.map((field, index) => (
          <div key={field.id} className="flex gap-2">
            <FormField
              control={form.control}
              name={`predefinedConditions.${index}.name`}
              render={({ field }) => (
                <FormControl className="flex-grow"><Input {...field} /></FormControl>
              )}
            />
            <Button variant="destructive" size="icon" onClick={() => remCond(index)}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => addCond({ id: crypto.randomUUID(), name: '' })}>
          <PlusCircle className="mr-2 h-4 w-4" /> {t("Add Condition")}
        </Button>
      </div>

      <div className="space-y-4 border-t pt-6">
        <Label>{t("Weather Regions")}</Label>
        {regions.map((field, index) => (
          <WeatherRegionFields
            key={field.id}
            control={form.control}
            watch={watch}
            regionIndex={index}
            removeRegion={remReg}
            predefinedConditions={form.watch("predefinedConditions")}
          />
        ))}
        <Button variant="outline" onClick={() => addReg({ id: crypto.randomUUID(), name: '', conditions: [] })}>
          <PlusCircle className="mr-2 h-4 w-4" /> {t("Add Region")}
        </Button>
      </div>
    </div>
  );
}

export function VisibilitySettings({ control }: { control: any }) {
  const { t } = useI18n();

   const visibilityKeys = [
      'Show Date',
      'Show Time Of Day',
      'Show Weather',
      'Show Region',
    ] as const;

    const descriptionKeys = [
      'Control whether players see the date.',
      'Control whether players see the time of day.',
      'Control whether players see the weather.',
      'Control whether players see the region.',
    ] as const;

  return (
    <div className="space-y-4">
      {visibilityKeys.map((key, index) => (
        <FormField
          key={key}
          control={control}
          name={`visibility.${key.replace(/ /g, '').replace('Show', 'show')}` as 'visibility.showDate'}
          render={({ field }) => (
            <FormItem className="flex items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <FormLabel>{t(key)}</FormLabel>
                <FormDescription>{t(descriptionKeys[index])}</FormDescription>
              </div>
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </FormControl>
            </FormItem>
          )}
        />
      ))}
    </div>
  );
}