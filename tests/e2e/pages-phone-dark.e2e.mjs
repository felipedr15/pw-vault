import { checkPages } from './pages.mjs'

await checkPages('phone dark', [
  ['small phone dark', { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true }, 'dark'],
])
