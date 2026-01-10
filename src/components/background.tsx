import { memo } from 'react'

function Background({color}: {color: string}) {
  const bgColor = `bg-${color}`
  return <div className={`absolute h-full w-full z-[-1] ${bgColor}`}/>
}

export default memo(Background)