// Run from the deck folder: node source/paint.mjs /path/to/deck-studio [scene ...]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [root, ...names] = process.argv.slice(2)
const { launchBrowser } = await import(pathToFileURL(resolve(root, 'scripts/browser_runtime.mjs')))
const browser = await launchBrowser()
try {
  const page = await browser.newPage()
  await page.exposeFunction('saveArt', (file, data) => {
    const bytes = Buffer.from(data.split(',')[1], 'base64')
    writeFileSync('images/' + file, bytes)
    console.log(file, bytes.length)
  })
  const scripts = ['ink','figures', ...(names.length ? names :
    ['rooms','bus','night','kitchen','tickets','relay','mirror'])]
  for (const name of scripts) {
    const code = readFileSync(new URL(name + '.js', import.meta.url), 'utf8')
    if (name === 'ink' || name === 'figures') await page.addScriptTag({content: code})
    else await page.evaluate('(async()=>{' + code + '})()')
  }
} finally { await browser.close() }
