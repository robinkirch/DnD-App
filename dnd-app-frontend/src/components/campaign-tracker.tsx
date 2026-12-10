'use client';
import { useState } from 'react';
import { isCampaignDm } from '@tavern/shared';
import type { Campaign, TimeOfDay } from '@/lib/types';
import { updateCampaignTracking } from '@/lib/data-service';
import { useI18n } from '@/context/i18n-context';

import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Sun, Moon, Sunrise, Sunset, Wind, Cloud, CloudRain, CloudSun, CloudSnow, CloudLightning, ArrowRight, CalendarDays, MapPin } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/context/auth-context';
import { errorText } from '@/lib/api-error';

interface CampaignTrackerProps {
  campaign: Campaign;
  setCampaign: (campaign: Campaign) => void;
}

const timeOfDayIcons: { [key in TimeOfDay]: React.JSX.Element } = {
  morning: <Sunrise className="h-5 w-5" />,
  noon: <Sun className="h-5 w-5" />,
  evening: <Sunset className="h-5 w-5" />,
  night: <Moon className="h-5 w-5" />,
};

const timeOfDayOrder: TimeOfDay[] = ['morning', 'noon', 'evening', 'night'];

const weatherIcons: { [key: string]: React.JSX.Element } = {
    'sunny': <Sun className="h-5 w-5" />,
    'cloudy': <Cloud className="h-5 w-5" />,
    'rain': <CloudRain className="h-5 w-5" />,
    'sun-cloud': <CloudSun className="h-5 w-5" />,
    'windy': <Wind className="h-5 w-5" />,
    'snow': <CloudSnow className="h-5 w-5" />,
    'storm': <CloudLightning className="h-5 w-5" />,
};

const getWeatherIcon = (weatherName: string | null) => {
    if (!weatherName) return <Cloud className="h-5 w-5" />;
    const lowerCaseName = weatherName.toLowerCase();
    const key = Object.keys(weatherIcons).find(k => lowerCaseName.includes(k));
    return key ? weatherIcons[key] : <Cloud className="h-5 w-5" />;
}

/**
 * Nur Anzeige von Tageszeit, Wetter, Datum und Region (Kartentisch), nach den Sichtbarkeits-Einstellungen des Trackers.
 * Ohne sichtbare Angabe nichts.
 */
export function TrackerNow({ campaign, className }: { campaign: Campaign; className?: string }) {
  const { t } = useI18n();
  const tracking = campaign.tracking;
  if (!tracking) return null;
  const { visibility } = tracking;
  const { day, month, year } = tracking.currentDate;
  const region = visibility.showRegion ? campaign.weatherSettings?.regions?.find(r => r.id === tracking.currentRegionId)?.name : undefined;
  const items = [
    visibility.showTimeOfDay && <span key="time" data-testid="tracker-now-time" className="flex items-center gap-1.5">{timeOfDayIcons[tracking.currentTimeOfDay]}{t(tracking.currentTimeOfDay)}</span>,
    visibility.showWeather && <span key="weather" data-testid="tracker-now-weather" className="flex items-center gap-1.5">{getWeatherIcon(tracking.currentWeather)}{tracking.currentWeather || t('N/A')}</span>,
    visibility.showDate && <span key="date" data-testid="tracker-now-date" className="flex items-center gap-1.5"><CalendarDays className="h-5 w-5" />{`${t('Day')} ${day}, ${t('Month')} ${month}, ${year} ${campaign.calendarSettings?.yearName ?? ''}`.trim()}</span>,
    region && <span key="region" data-testid="tracker-now-region" className="flex items-center gap-1.5"><MapPin className="h-5 w-5" />{region}</span>,
  ].filter(Boolean);
  if (items.length === 0) return null;
  return (
    <div aria-label={t('Campaign Tracker')} role="group" data-testid="tracker-now" className={className ?? 'flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold'}>
      {items}
    </div>
  );
}

export function CampaignTracker({ campaign, setCampaign }: CampaignTrackerProps) {
  const { user } = useAuth();
  const { t } = useI18n();
  const { toast } = useToast();
  
  const [selectedRegion, setSelectedRegion] = useState(campaign.tracking?.currentRegionId ?? null);

  const handleAdvanceTime = async () => {
    if (!campaign.tracking) return; 

    let { day, month, year } = campaign.tracking.currentDate;
    const { daysPerMonth, monthsPerYear } = campaign.calendarSettings;

    const currentIndex = timeOfDayOrder.indexOf(campaign.tracking.currentTimeOfDay);
    const nextIndex = (currentIndex + 1) % timeOfDayOrder.length;
    const newTimeOfDay = timeOfDayOrder[nextIndex];

    if (newTimeOfDay === 'morning') {
      day += 1;
      if (day > daysPerMonth) {
        day = 1;
        month += 1;
        if (month > monthsPerYear) {
          month = 1;
          year += 1;
        }
      }
    }
    
    const region = campaign.weatherSettings.regions.find(r => r.id === selectedRegion);
    let newWeather = campaign.tracking.currentWeather;

    if (region && region.conditions.length > 0) {
        const totalProb = region.conditions.reduce((acc, c) => acc + c.probability, 0);
        if (totalProb !== 100) {
          //sinnbefreit ?
             toast({ variant: 'destructive', title: t('Weather Error'), description: t('Weather probabilities for the region must sum to 100%.') });
        } else {
            const roll = Math.random() * 100;
            let cumulativeProb = 0;
            for (const conditionRef of region.conditions) {
                cumulativeProb += conditionRef.probability;
                if (roll <= cumulativeProb) {
                    const weatherCondition = campaign.weatherSettings.predefinedConditions.find(pc => pc.id === conditionRef.conditionId);
                    newWeather = weatherCondition?.name || t('N/A');
                    break;
                }
            }
        }
    }


    const newTracking = {
      ...campaign.tracking,
      currentDate: { day, month, year },
      currentTimeOfDay: newTimeOfDay,
      currentWeather: newWeather,
    };

    try {
      await updateCampaignTracking(campaign.id, newTracking);
      
      setCampaign({
        ...campaign,
        tracking: newTracking
      });
    } catch (error) {
      toast({ variant: 'destructive', title: t('Error'), description: errorText(error) || t('Failed to save the campaign settings.') });
    }
  };


  const handleRegionChange = async (regionId: string) => {
  if (!campaign.tracking) return;
  setSelectedRegion(regionId);

  const newTracking = { ...campaign.tracking, currentRegionId: regionId };

  try {
    await updateCampaignTracking(campaign.id, newTracking);
    setCampaign({
      ...campaign,
      tracking: newTracking
    });
    toast({ title: t("Region Updated"), description: t("The active region has been changed.")})
  } catch (error) {
     setSelectedRegion(campaign.tracking.currentRegionId ?? null);
     toast({ variant: 'destructive', title: t('Error'), description: errorText(error) });
  }
};

  // Zusätzliche Sicherheitsprüfung, falls campaign.tracking fehlt.
  // Das sollte aufgrund der Logik in der übergeordneten Komponente nicht passieren, 
  // ist aber sicherer.
  if (!campaign.tracking) {
    return (
        <p className="cr-soft">{t('Tracking data is not available for this campaign.')}</p>
    );
  }
  const { day, month, year } = campaign.tracking.currentDate;
  // DM oder Spieler mit dem Recht „Tracking bearbeiten“ (Sichtbarkeit bleibt beim DM)
  const canEditTracking = isCampaignDm(campaign, user?.username)
    || (!!user && campaign.userPermissions?.[user.username]?.canEditTracking === true);

  return (
    <section aria-label={t('Campaign Tracker')} className="cr-side" data-testid="campaign-tracker">
      <div className="cr-now">
        {campaign.tracking.visibility.showTimeOfDay && <span>{timeOfDayIcons[campaign.tracking.currentTimeOfDay]}<span>{t(campaign.tracking.currentTimeOfDay)}</span></span>}
        {campaign.tracking.visibility.showWeather && <span>{getWeatherIcon(campaign.tracking.currentWeather)}<span>{campaign.tracking.currentWeather || t('N/A')}</span></span>}
        {campaign.tracking.visibility.showDate && <span><CalendarDays className="h-5 w-5" /><span>{`${t('Day')} ${day}, ${t('Month')} ${month}, ${year} ${campaign.calendarSettings.yearName}`}</span></span>}
      </div>
      {canEditTracking && (
        <div className="cr-row">
          {campaign.tracking.visibility.showRegion && (
            <Select onValueChange={handleRegionChange} value={selectedRegion ?? ''} disabled={campaign.weatherSettings.regions?.length === 0}>
              <SelectTrigger className="w-[180px]"><SelectValue placeholder={t('Select a region...')} /></SelectTrigger>
              <SelectContent>
                {campaign.weatherSettings.regions?.map(region => <SelectItem key={region.id} value={region.id}>{region.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Button className="cr-btn" onClick={handleAdvanceTime}>{t('Advance Time')}<ArrowRight className="h-4 w-4" /></Button>
        </div>
      )}
    </section>
  );
}
