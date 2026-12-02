import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

const mapsDirectory = new URL('./public/maps/', import.meta.url)
const variantsDirectory = new URL('variants/', mapsDirectory)
const mapDigest = createHash('sha256').update(readFileSync(new URL('standard.svg', mapsDirectory)))
for (const name of readdirSync(variantsDirectory).filter(name => name.endsWith('.svg')).sort()) {
  mapDigest.update(name).update(readFileSync(new URL(name, variantsDirectory)))
}

// https://vite.dev/config/
export default defineConfig({
  define: {
    'import.meta.env.MAP_ASSET_REVISION': JSON.stringify(mapDigest.digest('hex').slice(0, 12))
  },
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
})
