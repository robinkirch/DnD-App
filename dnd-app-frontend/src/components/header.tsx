'use client';
import { LiveStatusIcon } from '@/components/live/live-status';
import { PresenceBar } from '@/components/live/presence-bar';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { LogOut, User as UserIcon, Languages, CircleHelp, Coins, HardDrive } from 'lucide-react';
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
  
  const hasEmptyCharacterName = user?.characterData ? Object.values(user.characterData).some(data => isNameMissing(data.characterName)) : false;
  // DMs bekommen ein Menü (Statistik, Tarif), bei Spielern öffnet der Klick direkt das Profil
  const isDm = user?.role === 'dm';
  const profileClass = 'flex min-w-0 items-center gap-2 sm:gap-3 rounded-md cursor-pointer hover:opacity-80 transition-opacity';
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

      <span className="inline-block max-w-[4.5rem] truncate text-sm min-[400px]:max-w-[7rem] text-muted-foreground sm:max-w-none" data-testid="header-user-name">
        {displayName}
      </span>
    </>
  );

  return (
    <header className={`sticky top-0 z-40 w-full ${tavern ? 'tv-top' : 'border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60'}`}>
     <TooltipProvider>
      <div className={tavern ? 'tv-wrap flex h-16 items-center' : 'container flex h-16 max-w-screen-2xl items-center'}>
        <Link href="/" className="mr-3 flex shrink-0 items-center space-x-3 sm:mr-6">
            {/* Logo ohne Schriftzug: der Name daneben kommt aus der Konfiguration */}
            <img src="/brand/logo-mark.webp" alt={appConfig.appName} width={34} height={40} className="h-10 w-auto" data-testid="header-logo" />
            <span className="font-headline text-xl font-bold text-primary hidden sm:inline-block">{appConfig.appName}</span>
        </Link>
        <div className="flex min-w-0 flex-1 items-center justify-end space-x-1 min-[400px]:space-x-2 sm:space-x-4">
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
              {isDm ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" data-tour="header-profile" aria-label={displayName} className={profileClass}>{profile}</button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setIsProfileOpen(true)}><UserIcon className="mr-2 h-4 w-4" />{t('Edit Profile')}{hasEmptyCharacterName && <MissingNameBadge className="ml-2" />}</DropdownMenuItem>
                    <DropdownMenuItem asChild><Link href="/account/stats"><HardDrive className="mr-2 h-4 w-4" />{t('Statistics')}</Link></DropdownMenuItem>
                    {pricingVisible && <DropdownMenuItem asChild><Link href="/account/plan"><Coins className="mr-2 h-4 w-4" />{t('Plan & prices')}</Link></DropdownMenuItem>}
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
