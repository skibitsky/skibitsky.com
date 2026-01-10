'use client'

import React, { useCallback } from 'react'
import { HoverCard, HoverCardArrow, HoverCardContent, HoverCardTrigger } from '@/components/hover-card'
import Image from 'next/image'
import { StaticImport } from 'next/dist/shared/lib/get-img-props'

interface Props {
  text: string
  color: string
  href: string
  image: StaticImport
  imageAlt: string
}

export default function SocialLink({text, color, href, image, imageAlt}: Props) {
  const textClassName = `text-${color} font-medium hover:underline`

  const preloadImage = useCallback(() => {
    const img = new window.Image()
    img.src = (image as { src: string }).src
  }, [image])

  return (
    <HoverCard openDelay={300}>
      <HoverCardTrigger asChild>
        <a
          className={textClassName}
          href={href}
          target="_blank"
          rel="noreferrer"
          onPointerEnter={preloadImage}
        >{text}</a>
      </HoverCardTrigger>
      <HoverCardContent side="top">
        <HoverCardArrow/>
        <Image src={image} alt={imageAlt} priority={true}/>
      </HoverCardContent>
    </HoverCard>
  )
}