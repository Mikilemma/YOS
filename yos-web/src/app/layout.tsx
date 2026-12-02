import type { Metadata, Viewport } from 'next';
import './globals.css';
import './design-tokens.css';
import AppShell from '../components/AppShell';
import { AuthProviderWrapper } from './auth-provider';

export const metadata: Metadata = {
  title: 'YOS — YAFRA Operating System',
  description: 'Integrated Operational & Project Management System for Geotechnical & Deep Foundation Engineering',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="manifest" href="/manifest.json" />        <link rel="apple-touch-icon" href="/icon-192.png" />
      </head>
      <body className="min-h-dvh bg-bg text-text-1 antialiased flex">
        <AuthProviderWrapper>
          <AppShell>{children}</AppShell>
        </AuthProviderWrapper>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').then(
                    function(registration) {
                      console.log('[YOS] ServiceWorker registered: ', registration.scope);
                    },
                    function(err) {
                      console.log('[YOS] ServiceWorker registration failed: ', err);
                    }
                  );
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
