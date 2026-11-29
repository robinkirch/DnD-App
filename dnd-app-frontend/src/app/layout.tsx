import type { Metadata } from 'next';
import { AuthProvider } from '@/context/auth-context';
import { QueryProvider } from '@/components/query-provider';
import { I18nProvider } from '@/context/i18n-context';
import { Toaster } from "@/components/ui/toaster"
import BackToTopButton from '@/components/BackToTopButton';
import { TourProvider } from '@/components/tour/tour-provider';
import { AccountGate } from '@/components/account/account-gate';
import './globals.css';
import { appConfig } from '@/lib/config';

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
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400..900;1,400..900&family=PT+Sans:ital,wght@0,400;0,700;1,400;1,700&family=Special+Elite&display=swap" rel="stylesheet" />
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
