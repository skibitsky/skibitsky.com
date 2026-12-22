import './globals.css'
import type { Metadata, Viewport } from 'next'
import { Klee_One } from 'next/font/google'
import { Analytics } from '@vercel/analytics/react'

const klee = Klee_One({ subsets: ['latin'], weight: '600', display: 'swap' })

export const metadata: Metadata = {
  metadataBase: new URL('https://skibitsky.com'),
  title: 'Gleb',
  description: 'Gleb is playing and making games. He’s also on Twitter.',
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#8fc07c' },
    { media: '(prefers-color-scheme: dark)', color: '#21433c' },
  ],
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={klee.className}>
        {children}
        <Analytics />
      </body>
    </html>
  )
}
