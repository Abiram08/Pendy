import { ArrowUpIcon, CheckIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LANGS } from '../lib/langs'
import { Arches, Spark } from './Arches'
import { Mascot } from './Mascot'
import { Story } from './Story'

/** "I have to pay the hostel fee by Friday", said the way people say it. Each one is tested against the live models. */
const SAY: Record<string, string> = {
  'en-IN': 'I have to pay the hostel fee by Friday.',
  'ta-IN': 'வெள்ளிக்கிழமைக்குள்ள ஹாஸ்டல் ஃபீஸ் கட்டணும்.',
  'hi-IN': 'मुझे शुक्रवार तक हॉस्टल की फीस भरनी है।',
  'te-IN': 'శుక్రవారం లోపు హాస్టల్ ఫీజు కట్టాలి.',
  'kn-IN': 'ಶುಕ್ರವಾರದೊಳಗೆ ಹಾಸ್ಟೆಲ್ ಶುಲ್ಕ ಕಟ್ಟಬೇಕು.',
  'ml-IN': 'വെള്ളിയാഴ്ചയ്ക്കുള്ളിൽ ഹോസ്റ്റൽ ഫീസ് അടയ്ക്കണം.',
  'bn-IN': 'শুক্রবারের মধ্যে হোস্টেলের ফি দিতে হবে।',
  'mr-IN': 'शुक्रवारपर्यंत हॉस्टेलची फी भरायची आहे.',
  'gu-IN': 'શુક્રવાર સુધીમાં હોસ્ટેલની ફી ભરવાની છે.',
  'pa-IN': 'ਸ਼ੁੱਕਰਵਾਰ ਤੱਕ ਹੋਸਟਲ ਦੀ ਫੀਸ ਭਰਨੀ ਹੈ।',
  'od-IN': 'ଶୁକ୍ରବାର ସୁଦ୍ଧା ହଷ୍ଟେଲ ଫି ଦେବାକୁ ହେବ।',
}

const TAKES = [
  ['The leave letter', 'Asks your name and class, then writes all of it.'],
  ['The bill nobody split', '₹18,600 between four is ₹4,650 each, message included.'],
  ['The complaint to the bank', 'Firm, polite, with the amount and the date in it.'],
  ['The job application', 'Reads the post, checks if you fit, plans your prep.'],
  ['The reply you keep rereading', 'Written. You only have to not overthink it.'],
]

const YOURS = [
  ['Paying', 'It keeps the date and nudges you the evening before.'],
  ['Calling', 'It gives you a first step so small it’s silly.'],
  ['Studying', 'Ten minutes with a timer, then it asks how it went.'],
  ['Turning up', 'You pick the time and place. It nudges you right then.'],
]

const HONEST = [
  ['No guessed deadlines', 'A date counts only if you said it. “By Friday” is worked out by a calendar, not by a model.'],
  ['No made-up facts', 'If Pendy doesn’t know your roll number, it asks or leaves a blank you can see.'],
  ['A second reader', 'A different AI model checks every document against what you said before you see it.'],
]

const PRODUCTS = [
  ['Sarvam 105B', 'Sorts what you said, breaks it into steps, then does the work'],
  ['Saaras', 'Hears you, in eleven languages'],
  ['Bulbul', 'Reads the message out before you send it'],
  ['Dictate', 'Adds a clean line to a draft when you say it'],
  ['Sarvam Translate', 'Shows an English letter in the language you think in'],
  ['Document AI', 'Reads the photo of the notice on the wall'],
  ['Sarvam Prism', 'Works out why you’re stuck, and scores a mock answer'],
  ['Token Factory', 'Runs the second reader'],
]

/** Everything under the box on a first visit: what Pendy is, shown with the kind of work it really returns. */
export function Site({ onTry }: { onTry: (text: string) => void }) {
  return (
    <div className="mt-24 space-y-28 sm:mt-32 sm:space-y-40">
      <Story />

      <section className="site-wide" aria-labelledby="split">
        <h2 id="split" className="site-title max-w-3xl">
          It takes the writing. You keep the showing up.
        </h2>
        <div className="mt-10 grid gap-12 md:grid-cols-[3fr_2fr] md:gap-16">
          <Deal title="Pendy does" items={TAKES} mark={<span className="mt-1 grid size-6 shrink-0 place-content-center rounded-md bg-brand text-white"><CheckIcon className="size-4" strokeWidth={3} /></span>} />
          <Deal title="You do, with a push" items={YOURS} mark={<span className="mt-1 size-6 shrink-0 rounded-full border-2 border-foreground/30" />} />
        </div>
      </section>

      <section className="site-wide" aria-labelledby="langs">
        <h2 id="langs" className="site-title max-w-3xl">
          Say it the way you’d say it to a friend.
        </h2>
        <p className="mt-4 max-w-xl text-lg text-muted-foreground">
          Eleven languages, mixed if you like. Pendy answers in yours, and writes to your college in English. Tap one to try it.
        </p>
        <ul className="mt-8 flex flex-wrap gap-2.5">
          {LANGS.map((l) => (
            <li key={l.code}>
              <button type="button" lang={l.code.slice(0, 2)} onClick={() => onTry(SAY[l.code])} className="press say-it">
                <span className="text-xs text-muted-foreground">{l.native}</span>
                <span className="font-heading text-lg leading-snug sm:text-xl">{SAY[l.code]}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="honest">
        <Arches width={240} className="block text-[#1b1c4b]" />
        <div className="night">
        <div className="site-wide py-20 sm:py-28">
          <h2 id="honest" className="site-title max-w-3xl">
            It never presses send. That one’s yours.
          </h2>
          <p className="mt-4 max-w-xl text-lg text-[#d5dbff]">
            Pendy opens your own email or WhatsApp with everything filled in. It can’t send, submit or pay, even if you ask nicely.
          </p>
          <dl className="mt-14 grid gap-10 md:grid-cols-3">
            {HONEST.map(([t, d]) => (
              <div key={t}>
                <Spark className="mb-4 size-5 text-[#9fb0ff]" />
                <dt className="font-heading text-2xl">{t}</dt>
                <dd className="mt-2 text-[#d5dbff]">{d}</dd>
              </div>
            ))}
          </dl>
        </div>
        </div>
      </section>

      <section className="site-wide grid gap-10 md:grid-cols-[2fr_3fr] md:gap-16" aria-labelledby="under">
        <div>
          <h2 id="under" className="site-title">
            Built on Sarvam, all the way down.
          </h2>
          <p className="mt-4 text-lg text-muted-foreground">Eight products. Each one does a job you can see.</p>
        </div>
        <dl className="divide-y">
          {PRODUCTS.map(([name, job]) => (
            <div key={name} className="grid gap-x-6 py-3.5 sm:grid-cols-[11rem_1fr]">
              <dt className="font-heading text-lg">{name}</dt>
              <dd className="text-muted-foreground sm:pt-0.5">{job}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="site-wide" aria-labelledby="end">
        <div className="story-stage flex! flex-col items-center px-6 pt-16 text-center">
        <h2 id="end" className="site-title max-w-2xl">
          You read this whole page to avoid something.
        </h2>
        <Button size="lg" className="mt-8 mb-14 h-12 px-7 text-base" onClick={() => onTry('')}>
          <ArrowUpIcon /> Fine, let’s do it
        </Button>
          <div className="relative mt-auto flex w-full justify-center">
            <Arches width={300} className="absolute bottom-0 left-1/2 w-[80rem] -translate-x-1/2 text-[#8fa3fb]" />
            <span className="relative translate-y-6">
              <Mascot mood="sleepy" size={150} />
            </span>
          </div>
        </div>
      </section>
    </div>
  )
}

function Deal({ title, items, mark }: { title: string; items: string[][]; mark: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-base text-muted-foreground">{title}</h3>
      <ul className="mt-5 space-y-5">
        {items.map(([name, how]) => (
          <li key={name} className="flex gap-4">
            {mark}
            <div>
              <p className="font-heading text-2xl leading-tight">{name}</p>
              <p className="mt-1 text-muted-foreground">{how}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
