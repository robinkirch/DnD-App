'use client';
import { LiveStatusIcon } from '@/components/live/live-status';
import { PresenceBar } from '@/components/live/presence-bar';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { LogOut, User as UserIcon, Languages, CircleHelp, Coins } from 'lucide-react';
import { ChangelogButton } from './dialogs/changelog-dialog';
import { useTour } from './tour/tour-provider';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { useI18n } from '@/context/i18n-context';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { UserProfileDialog } from './dialogs/userprofile-modal';
import { useState } from 'react';
import { TavernThemeToggle } from './tavern/tavern-theme';
import { isNameMissing, MissingNameBadge } from './account/missing-name-badge';
import type { Campaign, UserDTO } from '@/lib/types';
import { useQueryClient } from '@tanstack/react-query';
import { updateUser } from '@/lib/data-service';
import { toast } from '@/hooks/use-toast';
import { appConfig } from '@/lib/config';
import { thumbnailUrl } from '@/lib/image-url';
import { pricingVisible } from '@/lib/pricing';

/**
 * Kopfzeile. Mit `campaign` (Kampagnenseite) zeigt sie Charakterbild und -namen dieser Kampagne,
 * sonst bzw. ohne eigenes Bild/Namen das Benutzerbild und den Username.
 * `tavern` (Startseite, Vorlagen-Builder): Aussehen als Deckenbalken und Umschalter hell/dunkel.
 */
export function Header({ campaign, tavern = false }: { campaign?: Campaign | null; tavern?: boolean } = {}) {
  const { user, logout, updateSession } = useAuth();
  const queryClient = useQueryClient();
  const me = campaign && user ? campaign.invitedUsernames?.find(p => p.username === user.username) : undefined;
  const displayName = me?.characterName || user?.username;
  const displayImage = me?.characterImage || user?.avatar || undefined;
  const router = useRouter();
  const { language, setLanguage, t } = useI18n();
  const tour = useTour();

  const [isProfileOpen, setIsProfileOpen] = useState(false);

  const handleUpdateProfile = async (values: UserDTO) => {
    try {
      const { user: profile, token, failedGrimoires } = await updateUser(values);
      await updateSession(profile, token);
      // Kampagnen (Spielerlisten mit Charakterbildern) und Logs neu laden
      await queryClient.invalidateQueries();

      if (failedGrimoires.length > 0) {
        toast({
          title: t('Profile partially updated'),
          description: t('Some grimoire databases could not be updated: {{grimoires}}', { grimoires: failedGrimoires.join(', ') }),
          variant: 'destructive',
        });
      } else {
        toast({ title: t('Profile updated'), description: t('Your changes have been saved.') });
      }

    } catch (error: any) {
      const message = error.message || 'Update failed';

      if (message.toLowerCase().includes('password') || message.toLowerCase().includes('taken')) {
        throw error; 
      } 
      toast({ title: t('Error'), description: t(message), variant: 'destructive'});
      throw error; 
    }
  };

  const handleLogout = () => {
    logout();
    router.push('/login');
  };
  
  const TankardIcon = (props: React.SVGProps<SVGSVGElement>) => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
        <path d="M3 11h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8c0-1.1.9-2 2-2h2" />
        <path d="M14 9V5a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v4" />
        <path d="M18 11v10" />
    </svg>
  );

  const hasEmptyCharacterName = user?.characterData ? Object.values(user.characterData).some(data => isNameMissing(data.characterName)) : false;
  // „Tarif & Preise“ nur für DMs (Spieler zahlen nie); sonst öffnet der Klick direkt das Profil
  const showPlan = pricingVisible && user?.role === 'dm';
  const profileClass = 'flex items-center gap-3 rounded-md cursor-pointer hover:opacity-80 transition-opacity';
  const profile = (
    <>
      <div className="relative">
        <Avatar className="h-8 w-8">
          <AvatarImage src={thumbnailUrl(displayImage)} alt={displayName} />
          <AvatarFallback>
            <UserIcon className="h-4 w-4" />
          </AvatarFallback>
        </Avatar>

        {/* Live-Verbindung als Punkt oben links am Profilbild (nur auf Kampagnenseiten) */}
        <LiveStatusIcon badge className="absolute -left-1.5 -top-1.5" />
        {hasEmptyCharacterName && <MissingNameBadge className="absolute -top-1 -right-1 animate-pulse border-2 border-background" />}
      </div>

      <span className="text-sm text-muted-foreground hidden sm:inline-block" data-testid="header-user-name">
        {displayName}
      </span>
    </>
  );

  return (
    <header className={`sticky top-0 z-40 w-full ${tavern ? 'tv-top' : 'border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60'}`}>
     <TooltipProvider>
      <div className={tavern ? 'tv-wrap flex h-16 items-center' : 'container flex h-16 max-w-screen-2xl items-center'}>
        <Link href="/" className="mr-6 flex items-center space-x-3">
            <TankardIcon className="h-7 w-7 text-primary" />
            <span className="font-headline text-xl font-bold text-primary hidden sm:inline-block">{appConfig.appName}</span>
        </Link>
        <div className="flex flex-1 items-center justify-end space-x-2 sm:space-x-4">
           <PresenceBar className="hidden sm:flex" />
           {tavern && <TavernThemeToggle />}
           <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className='h-9 w-9' data-tour="header-language">
                  <Languages className="h-4 w-4" />
                  <span className="sr-only">{t('Change language')}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup value={language} onValueChange={(value) => setLanguage(value as 'en' | 'de')}>
                  <DropdownMenuRadioItem value="en">English</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="de">Deutsch</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
         {user && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost" size="icon" className="h-9 w-9" data-tour="header-help"
                    onClick={() => tour.start()} disabled={!tour.current} aria-label={t('Start tour')}
                  >
                    <CircleHelp className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('Start tour')}</TooltipContent>
              </Tooltip>
              <ChangelogButton />
              {showPlan ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" data-tour="header-profile" aria-label={displayName} className={profileClass}>{profile}</button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setIsProfileOpen(true)}><UserIcon className="mr-2 h-4 w-4" />{t('Edit Profile')}{hasEmptyCharacterName && <MissingNameBadge className="ml-2" />}</DropdownMenuItem>
                    <DropdownMenuItem asChild><Link href="/account/plan"><Coins className="mr-2 h-4 w-4" />{t('Plan & prices')}</Link></DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <button type="button" data-tour="header-profile" aria-label={displayName} className={profileClass} onClick={() => setIsProfileOpen(true)}>{profile}</button>
              )}

              <Button variant="ghost" size="sm" onClick={handleLogout}>
                <LogOut className="mr-1 h-4 w-4" />
                <span className="hidden sm:inline">{t('Logout')}</span>
              </Button>

              <UserProfileDialog 
                user={user} 
                isOpen={isProfileOpen} 
                onOpenChange={setIsProfileOpen} 
                onSave={handleUpdateProfile}
              />
            </>
          )}
        </div>
      </div>
      </TooltipProvider>
    </header>
  );
}
