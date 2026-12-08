import type { Metadata } from 'next';
import { AuthProvider } from '@/context/auth-context';
import { QueryProvider } from '@/components/query-provider';
import { I18nProvider } from '@/context/i18n-context';
import { Toaster } from "@/components/ui/toaster"
import BackToTopButton from '@/components/BackToTopButton';
import { TourProvider } from '@/components/tour/tour-provider';
import { AccountGate } from '@/components/account/account-gate';
import './fonts/fonts.css';
import './globals.css';
import '@/components/tavern/tavern.css';
import '@/components/campaign-room/room.css';
import { appConfig, TAVERN_THEME_SCRIPT } from '@/lib/config';

export const metadata: Metadata = {
  title: appConfig.appName,
  description: 'Pen & Paper campaign companion',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: TAVERN_THEME_SCRIPT }} />
      </head>
      <body className="font-body antialiased bg-background min-h-screen">
        <QueryProvider>
          <AuthProvider>
            <I18nProvider>
              <TourProvider>
                <AccountGate>{children}</AccountGate>
                <Toaster />
                <BackToTopButton />
              </TourProvider>
            </I18nProvider>
          </AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
