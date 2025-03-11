import './globals.css'
import { Inter, Nunito } from 'next/font/google'
import { Analytics } from "@vercel/analytics/react"

const inter = Inter({ subsets: ['latin']})
const nunito = Nunito({ subsets: ['latin'], display: 'swap' })

export const metadata = {
  title: 'Gleb Skibitsky',
  description: 'Personal website of Gleb Skibitksy.',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className={`${nunito.className} relative h-screen w-screen flex-col items-center justify-center bg-center overflow-x-hidden`}>
        {children}
        <Analytics />
      </body>
    </html>
  )
}
