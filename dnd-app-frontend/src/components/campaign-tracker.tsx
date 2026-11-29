'use client';
import { useState } from 'react';
import { isCampaignDm } from '@tavern/shared';
import type { Campaign, TimeOfDay } from '@/lib/types';
import { updateCampaignTracking } from '@/lib/data-service';
import { useI18n } from '@/context/i18n-context';

import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Sun, Moon, Sunrise, Sunset, Wind, Cloud, CloudRain, CloudSun, CloudSnow, CloudLightning, ArrowRight } from 'lucide-react';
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
    'sunny': <Sun className="h-5 w-5 text-yellow-400" />,
    'cloudy': <Cloud className="h-5 w-5 text-gray-400" />,
    'rain': <CloudRain className="h-5 w-5 text-blue-400" />,
    'sun-cloud': <CloudSun className="h-5 w-5 text-yellow-400" />,
    'windy': <Wind className="h-5 w-5 text-gray-400" />,
    'snow': <CloudSnow className="h-5 w-5 text-white" />,
    'storm': <CloudLightning className="h-5 w-5 text-yellow-400" />,
};

const getWeatherIcon = (weatherName: string | null) => {
    if (!weatherName) return <Cloud className="h-5 w-5 text-gray-400" />;
    const lowerCaseName = weatherName.toLowerCase();
    const key = Object.keys(weatherIcons).find(k => lowerCaseName.includes(k));
    return key ? weatherIcons[key] : <Cloud className="h-5 w-5 text-gray-400" />;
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
        <Card className="mb-8 p-6 text-center text-muted-foreground border-dashed">
            {t('Tracking data is not available for this campaign.')}
        </Card>
    );
  }
  const { day, month, year } = campaign.tracking.currentDate;
  // DM oder Spieler mit dem Recht „Tracking bearbeiten“ (Sichtbarkeit bleibt beim DM)
  const canEditTracking = isCampaignDm(campaign, user?.username)
    || (!!user && campaign.userPermissions?.[user.username]?.canEditTracking === true);

  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle className="font-headline">{t('Campaign Tracker')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col sm:flex-row gap-6 justify-between items-start sm:items-center">
         <div className='flex items-center gap-6 flex-wrap'>
            {campaign.tracking.visibility.showTimeOfDay && (
              <div className='flex items-center gap-2'>
                  {timeOfDayIcons[campaign.tracking.currentTimeOfDay]}
                  <span className='font-semibold text-lg'>{t(campaign.tracking.currentTimeOfDay)}</span>
              </div>
            )}
            
            {campaign.tracking.visibility.showWeather && (
              <>
                <div className="h-10 w-px bg-border hidden sm:block" />
                <div className='flex items-center gap-2'>
                    {getWeatherIcon(campaign.tracking.currentWeather)}
                    <span className='font-semibold text-lg'>{campaign.tracking.currentWeather || t('N/A')}</span>
                </div>
              </>
            )}

             {campaign.tracking.visibility.showDate && (
                <>
                  <div className="h-10 w-px bg-border hidden sm:block" />
                  <div className='flex items-center gap-2'>
                      <span className='font-semibold text-lg'>{`${t('Day')} ${day}, ${t('Month')} ${month}, ${year} ${campaign.calendarSettings.yearName}`}</span>
                  </div>
                </>
             )}
         </div>
         {canEditTracking && (
            <div className='flex items-center gap-2 w-full sm:w-auto'>
                {campaign.tracking.visibility.showRegion && (
                    <Select onValueChange={handleRegionChange} value={selectedRegion ?? ''} disabled={campaign.weatherSettings.regions?.length === 0}>
                        <SelectTrigger className="w-full sm:w-[180px]">
                            <SelectValue placeholder={t('Select a region...')} />
                        </SelectTrigger>
                        <SelectContent>
                            {campaign.weatherSettings.regions?.map(region => (
                                <SelectItem key={region.id} value={region.id}>{region.name}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
                <Button onClick={handleAdvanceTime}>
                    {t('Advance Time')} <ArrowRight className='ml-2 h-4 w-4' />
                </Button>
            </div>
         )}
      </CardContent>
    </Card>
  );
}