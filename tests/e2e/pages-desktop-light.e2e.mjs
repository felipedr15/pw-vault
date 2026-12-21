import { checkPages } from './pages.mjs'

await checkPages('desktop light', [
  ['desktop light', { viewport: { width: 1280, height: 850 } }, 'light'],
])
