import { chromium } from 'playwright'

const browser = await chromium.launch({ headless: true, args: ['--remote-debugging-port=9222', '--no-sandbox'] })
console.log('CDP chrome up')
await new Promise(resolve => setTimeout(resolve, 1000 * 60 * 60)
)
