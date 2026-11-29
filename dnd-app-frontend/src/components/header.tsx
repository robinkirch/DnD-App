'use client';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { LogOut, User as UserIcon, Languages, CircleHelp } from 'lucide-react';
import { ChangelogButton } from './dialogs/changelog-dialog';
import { useTour } from './tour/tour-provider';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { useI18n } from '@/context/i18n-context';
import {
  DropdownMenu,
  DropdownMenuContent,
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
import type { Campaign, UserDTO } from '@/lib/types';
import { useQueryClient } from '@tanstack/react-query';
import { updateUser } from '@/lib/data-service';
import { toast } from '@/hooks/use-toast';
import { appConfig } from '@/lib/config';
import { thumbnailUrl } from '@/lib/image-url';

/**
 * Kopfzeile. Mit `campaign` (Kampagnenseite) zeigt sie Charakterbild und -namen dieser Kampagne,
 * sonst bzw. ohne eigenes Bild/Namen das Benutzerbild und den Username.
 */
export function Header({ campaign }: { campaign?: Campaign | null } = {}) {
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

  const hasEmptyCharacterName = user?.characterData ? Object.values(user.characterData).some(data => !data.characterName || data.characterName.trim() === '') : false;
  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
     <TooltipProvider>
      <div className="container flex h-16 max-w-screen-2xl items-center">
        <Link href="/" className="mr-6 flex items-center space-x-3">
            <TankardIcon className="h-7 w-7 text-primary" />
            <span className="font-headline text-xl font-bold text-primary hidden sm:inline-block">{appConfig.appName}</span>
        </Link>
        <div className="flex flex-1 items-center justify-end space-x-2 sm:space-x-4">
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
              <div
                data-tour="header-profile"
                className="flex items-center gap-3 cursor-pointer hover:opacity-80 transition-opacity" 
                onClick={() => setIsProfileOpen(true)}
              >
                <div className="relative">
                  <Avatar className="h-8 w-8">
                    <AvatarImage src={thumbnailUrl(displayImage)} alt={displayName} />
                    <AvatarFallback>
                      <UserIcon className="h-4 w-4" />
                    </AvatarFallback>
                  </Avatar>

                  {hasEmptyCharacterName && (
                    <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-yellow-500 text-[10px] font-bold text-black shadow-sm animate-pulse border-2 border-background">
                      !
                    </span>
                  )}
                </div>

                <span className="text-sm text-muted-foreground hidden sm:inline-block" data-testid="header-user-name">
                  {displayName}
                </span>
              </div>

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
