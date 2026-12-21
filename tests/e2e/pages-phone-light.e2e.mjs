import { checkPages } from './pages.mjs'

await checkPages('phone light', [
  ['phone light', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, 'light'],
])
