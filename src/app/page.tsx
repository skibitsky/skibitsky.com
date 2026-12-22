import { Lawn } from '@/animal/lawn'

const words = (text: string) => text.split(' ').map((word, i) => [i > 0 && ' ', <span key={word} data-word>{word}</span>])

export default function Home() {
  return (
    <Lawn>
      <h1>Gleb</h1>
      <p>
        <span className="line">
          <span className="part">{words('is playing')}</span> <span className="part">{words('and making games.')}</span>
        </span>{' '}
        <span className="line">
          {words('He’s also on')}{' '}
          <span data-word>
            <a href="https://x.com/skibitsky">Twitter</a>.
          </span>
        </span>
      </p>
    </Lawn>
  )
}
