import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// `npm run icons` regenerates public/icons/*.png|ico from public/icons/icon.svg.
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: '#2f6fe4' } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: '#2f6fe4' } },
  },
  images: ['public/icons/icon.svg'],
})
