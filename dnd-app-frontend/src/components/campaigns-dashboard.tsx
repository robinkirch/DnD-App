'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState } from 'react';

import { useAuth } from '@/context/auth-context';
import { createCampaign, copyCampaign, deleteCampaign, type NewCampaignData } from '@/lib/data-service';
import { queryKeys, useCampaigns, useGrimoires, useInvalidate } from '@/lib/queries';
import { useTourPage } from './tour/tour-provider';
import { campaignDmUsername } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';

import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowRight, PlusCircle, BookHeart, Shield, Users, Copy, CalendarIcon, Trash2, LayoutTemplate } from 'lucide-react';
import { Badge } from './ui/badge';
import { CreateCampaignDialog } from './dialogs/create-campaign-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { GrimoireGrid } from './grimoire-grid';
import { TemplatesTab } from './templates/templates-tab';
import { Skeleton } from './ui/skeleton';
import { Avatar, AvatarImage, AvatarFallback } from './ui/avatar';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { TooltipPortal } from '@radix-ui/react-tooltip';
import { thumbnailUrl } from '@/lib/image-url';

export default function CampaignsDashboard() {
    const { user } = useAuth();
    const { t } = useI18n();
    const { toast } = useToast();
    const [isCreateDialogOpen, setCreateDialogOpen] = useState(false);

    const campaignsQuery = useCampaigns(!!user);
    const grimoiresQuery = useGrimoires(!!user);
    const campaigns = campaignsQuery.data ?? [];
    const grimoires = grimoiresQuery.data ?? [];
    const isLoading = campaignsQuery.isPending;
    useTourPage('dashboard', { ready: !isLoading && !!user, isDm: user?.role === 'dm' });
    const invalidate = useInvalidate();
    const reloadCampaigns = () => invalidate(queryKeys.campaigns);

    /** Fehler gehen an den Dialog (Meldung im Formular, Dialog bleibt offen). */
    const handleCreateCampaign = async (formData: NewCampaignData) => {
        if (!user) return;
        await createCampaign(formData);
        await reloadCampaigns();
        setCreateDialogOpen(false);
        toast({ title: t('Campaign Created'), description: t('The new campaign has been successfully created.') });
    };
  
  const handleCopyCampaign = async (campaignId: string) => {
    if (!user) return;
    
    try {
        await copyCampaign(campaignId);
        await reloadCampaigns();
        toast({ title: t('Campaign Copied'), description: t('The campaign was successfully copied.') });
    } catch (error) {
        toast({ 
            title: t('Error'),
            description: t('Failed to copy the campaign.'),
            variant: 'destructive'
        });
    }
  };

    const { showConfirm, confirmDialog } = useConfirmDialog();
  

    const handleDeleteCampaign = async (campaignId: string) => {
        if (!user) return;
        showConfirm(
            t('Remove Campaign'),
            t('Are you sure you want to remove this campaign? This does delete the data itself, but doesnt remove the grimoire.'),
            t('Campaign deleted'),
            async () => {
                await deleteCampaign(campaignId);
                await reloadCampaigns();
            },
            t('Failed to delete the campaign.'),
            t('The campaign was successfully deleted.'),
        );
    };


  if (isLoading || !user) {
    return (
      <div className="container py-8">
        <div className="flex justify-between items-center mb-8">
          <div>
            <Skeleton className="h-10 w-72 mb-2" />
            <Skeleton className="h-6 w-96" />
          </div>
          <Skeleton className="h-10 w-36" />
        </div>
        <Skeleton className="h-10 w-[400px] mb-6" />
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-80 w-full rounded-lg" />
          <Skeleton className="h-80 w-full rounded-lg" />
          <Skeleton className="h-80 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  return (
    <>
        {confirmDialog}
        <CreateCampaignDialog 
            isOpen={isCreateDialogOpen} 
            onOpenChange={setCreateDialogOpen}
            onCreate={handleCreateCampaign}
            grimoires={grimoires}
        />

      <div className="container py-8">
        <div className="flex justify-between items-center mb-8">
          <div>
              <h1 className="font-headline text-4xl font-bold mb-2">{t('Your Dashboard')}</h1>
              <p className="text-muted-foreground">{t('Welcome back, {{username}}. Manage your campaigns and grimoires.', { username: user.username || '' })}</p>
          </div>
            {user.role === 'dm' && (
              <Button onClick={() => setCreateDialogOpen(true)} data-tour="create-campaign">
                  <PlusCircle className="mr-2 h-4 w-4" />
                  {t('Create Campaign')}
              </Button>
          )}
        </div>
        
        <Tabs defaultValue="campaigns" className="w-full">
            <TabsList className={`grid w-full ${user.role === 'dm' ? 'grid-cols-3 md:w-[600px]' : 'grid-cols-1 md:w-[200px]'}`}>
                <TabsTrigger value="campaigns">
                    <Shield className='mr-2 h-4 w-4' />
                    {t('Campaigns')}
                </TabsTrigger>
                {user.role === 'dm' && (
                    <TabsTrigger value="grimoires" data-tour="grimoires-tab">
                        <BookHeart className='mr-2 h-4 w-4'/>
                        {t('Grimoires')}
                    </TabsTrigger>
                )}
                {user.role === 'dm' && (
                    <TabsTrigger value="templates" data-testid="templates-tab" data-tour="templates-tab">
                        <LayoutTemplate className='mr-2 h-4 w-4'/>
                        {t('Game templates')}
                    </TabsTrigger>
                )}
            </TabsList>
            <TabsContent value="campaigns" className='py-6'>
                 <TooltipProvider>
                    {campaigns.length > 0 ? (
                    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" data-tour="campaign-list">
                        {campaigns.map((campaign) => {
                            const dmName = campaignDmUsername(campaign);
                            //kommt ungünstig vom backend
                            const rawData: any = campaign.tracking; 
                            let trackingData;
                            const rawDataCal: any = campaign.calendarSettings; 
                            let calendarData;

                            if (rawData && typeof rawData.tracking === 'string') {
                                trackingData = JSON.parse(rawData.tracking);
                            } else if (typeof rawData === 'string') {
                                trackingData = JSON.parse(rawData);
                            } else {
                                trackingData = rawData;
                            }

                            if (rawDataCal && typeof rawDataCal.calendarSettings === 'string') {
                                calendarData = JSON.parse(rawDataCal.calendarSettings);
                            } else if (typeof rawDataCal === 'string') {
                                calendarData = JSON.parse(rawDataCal);
                            } else {
                                calendarData = rawDataCal;
                            }

                            const day = trackingData?.currentDate?.day ?? 1;
                            const month = trackingData?.currentDate?.month ?? 1;
                            const year = trackingData?.currentDate?.year ?? 1000;
                            const yearName = calendarData?.yearName ?? ""

                            const dateString = `${t('Day')} ${day}, ${t('Month')} ${month}, ${year} ${yearName}`;
                          return (
                            <Card key={campaign.id} className="flex flex-col overflow-hidden transition-transform duration-300 ease-in-out hover:-translate-y-1 hover:shadow-xl hover:shadow-primary/10">
                                <CardHeader className="relative p-0 h-48 w-full">
                                    {dmName === user.username && (
                                        <>
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Button variant="outline" 
                                                        size="icon" 
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleCopyCampaign(campaign.id);
                                                        }}
                                                        style={{position: "absolute", zIndex: "2", margin: "5px 5px"}}
                                                        >
                                                        <Copy className="h-4 w-4" />
                                                    </Button>
                                                </TooltipTrigger>
                                                <TooltipPortal>
                                                    <TooltipContent>
                                                        <p>{t('Copy Campaign')}</p>
                                                    </TooltipContent>
                                                </TooltipPortal>
                                            </Tooltip>
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Button variant="outline" 
                                                        size="icon" 
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            e.preventDefault();
                                                            handleDeleteCampaign(campaign.id);
                                                        }}
                                                        style={{position: "absolute", zIndex: "2", margin: "5px 52px"}}
                                                        >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </TooltipTrigger>
                                                <TooltipPortal>
                                                    <TooltipContent>
                                                        <p>{t('Remove Campaign')}</p>
                                                    </TooltipContent>
                                                </TooltipPortal>
                                            </Tooltip>
                                        </>
                                    )}
                                    {campaign.image ? (
                                        <Image
                                            src={thumbnailUrl(campaign.image)}
                                            alt={campaign.name}
                                            fill
                                            className="object-cover"
                                            style={{marginTop: "0px"}}
                                        />
                                    ) : (
                                        <div className='w-full h-full bg-muted'/>
                                    )}
                                    
                                    {dmName === user.username ? (
                                        <Badge variant="destructive" className="absolute top-4 right-4 bg-accent text-accent-foreground">{t('DM')}</Badge>
                                    ) : (
                                        <Badge variant="secondary" className="absolute top-4 right-4">{t('Player')}</Badge>
                                    )}
                                </CardHeader>
                                <div className="flex flex-col flex-1 p-6">
                                    <CardTitle className="font-headline text-2xl mb-2">{campaign.name}</CardTitle>
                                    <CardDescription className="flex-1 line-clamp-3 mb-4">{campaign.description}</CardDescription>
                                    
                                    <div className="flex justify-between items-center text-sm text-muted-foreground mb-4">
                                        <div className="flex items-center gap-2">
                                            <CalendarIcon className="h-4 w-4" />
                                            <span>{dateString}</span>
                                        </div>
                                    </div>
                                    
                                    <div className='mb-4'>
                                        <div className='flex items-center gap-2 text-sm text-muted-foreground mb-2'>
                                            <Users className='h-4 w-4' />
                                            <span>{t('Players')}</span>
                                        </div>
                                        <div className='flex flex-wrap items-center gap-2'>
                                            {[...(campaign.invitedUsernames ?? [])].sort((a, b) => (a.username === dmName ? -1 : b.username === dmName ? 1 : 0)).map(u => {
                                                const isDm = u.username === dmName;
                                                return(
                                                <Tooltip key={u.username}>
                                                    <TooltipTrigger>
                                                        <Avatar className={`h-14 w-14 border-2 ${isDm ? 'border-primary' : 'border-muted'}`}>
                                                            {(u.characterImage || u.avatar) && <AvatarImage src={thumbnailUrl(u.characterImage || u.avatar) || undefined} alt={u.characterName || u.username} />}
                                                            <AvatarFallback>{u.username.charAt(0).toUpperCase()}</AvatarFallback>
                                                        </Avatar>
                                                    </TooltipTrigger>
                                                    <TooltipContent>
                                                        <p>{u.characterName ? `${u.characterName} (${u.username})` : u.username} {isDm ? `- ${t("DM")}` : ""}</p>
                                                    </TooltipContent>
                                                </Tooltip>
                                            )})}
                                        </div>
                                    </div>

                                    <CardFooter className="p-0 pt-6 mt-auto flex justify-between gap-2">
                                        <Button asChild className="w-full">
                                            <Link href={`/campaigns/${campaign.id}`}>
                                                {t('Open Campaign')}
                                                <ArrowRight className="ml-2 h-4 w-4" />
                                            </Link>
                                        </Button>
                                    </CardFooter>
                                </div>
                            </Card>
                          )
                        })}
                    </div>
                    ) : (
                    <div className="flex flex-col items-center justify-center text-center py-16 border-2 border-dashed rounded-lg">
                        {user.role === 'dm' ? (
                            <>
                                <p className="text-lg text-muted-foreground">{t("You haven't created any campaigns yet.")}</p>
                                <Button onClick={() => setCreateDialogOpen(true)} className="mt-4">
                                    <PlusCircle className="mr-2 h-4 w-4" />
                                    {t('Create Your First Campaign')}
                                </Button>
                            </>
                        ) : (
                            <>
                                <p className="text-lg text-muted-foreground">{t('No campaigns found.')}</p>
                                <p className="text-sm text-muted-foreground">{t('Ask your Dungeon Master for an invitation!')}</p>
                            </>
                        )}
                    </div>
                    )}
                </TooltipProvider>
            </TabsContent>
            {user.role === 'dm' && (
                <TabsContent value="grimoires" className='py-6'>
                    <GrimoireGrid />
                </TabsContent>
            )}
            {user.role === 'dm' && (
                <TabsContent value="templates" className='py-6'>
                    <TemplatesTab />
                </TabsContent>
            )}
        </Tabs>
      </div>
    </>
  );
}