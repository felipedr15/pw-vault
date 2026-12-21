import { checkPages } from './pages.mjs'

await checkPages('desktop dark', [
  ['desktop dark', { viewport: { width: 1280, height: 850 } }, 'dark'],
])
