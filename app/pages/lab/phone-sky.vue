<script setup lang="ts">
import { CV_URL, SITE_NAV } from '~/data/site-nav'

// Phone layouts for the full 16:10 stars image that never crop it. Pick one
// with ?v=… or the switcher at the top. The image's edges are a near-uniform
// #060715 (sampled from the original), so the sky variants paint the whole
// screen that colour and the picture blends into it.
definePageMeta({ layout: false })

useSeoMeta({ title: 'Lab: phone sky', robots: 'noindex' })

const VARIANTS = [
  { id: 'column', label: 'Column' },
  { id: 'bleed', label: 'Full-bleed' },
  { id: 'stage', label: 'Night stage' },
  { id: 'ambient', label: 'Ambient' },
  { id: 'rotate', label: 'Rotated' }
] as const

type Variant = typeof VARIANTS[number]['id']

const SKY: Variant[] = ['stage', 'ambient', 'rotate']

const route = useRoute()
const variant = computed<Variant>(() => VARIANTS.find(v => v.id === route.query.v)?.id ?? 'column')
const sky = computed(() => SKY.includes(variant.value))

const homeNav = SITE_NAV.filter(item => item.to !== '/watches')
</script>

<template>
  <main class="home" :class="[`v-${variant}`, { sky }]">
    <img v-if="variant === 'ambient'" src="/stars.webp" alt="" class="ambient">
    <h1>Nick Chow</h1>
    <div class="frame">
      <img src="/stars.webp" alt="" width="1280" height="800" class="stars">
    </div>
    <nav class="home-nav" aria-label="Primary navigation">
      <NuxtLink v-for="item in homeNav" :key="item.to" :to="item.to">{{ item.label }}</NuxtLink>
      <a :href="CV_URL" target="_blank" rel="noopener">CV</a>
      <ThemeToggle />
    </nav>
    <p class="home-footer">
      <NuxtLink to="/sitemap">Site map</NuxtLink>
    </p>

    <nav class="switcher" aria-label="Layout variants">
      <NuxtLink
        v-for="v in VARIANTS"
        :key="v.id"
        :to="{ query: { v: v.id } }"
        :aria-current="v.id === variant ? 'page' : undefined"
      >{{ v.label }}</NuxtLink>
    </nav>
  </main>
</template>

<style scoped>
/* Same layout as app/pages/index.vue. */
.home {
  position: relative;
  isolation: isolate;
  display: grid;
  align-content: center;
  gap: 1.25rem;
  box-sizing: border-box;
  width: min(100% - 2rem, 40rem);
  min-height: 100svh;
  margin: 0 auto;
  padding: 3rem 0;
}

.stars {
  display: block;
  width: 100%;
  height: auto;
}

.home-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
  font-weight: 650;
}

.home-footer {
  margin: 0;
  font-size: 0.85rem;
}

.home-footer a {
  color: var(--muted);
  text-decoration: none;
}

/* Sky variants: the screen takes the image's edge colour, always dark,
   whatever the site theme. */
.sky {
  --heading: #e8ede5;
  --text: #d6dbd4;
  --link: #d66b5d;
  --link-underline: rgba(88, 185, 194, 0.35);
  --link-hover: #d4945a;
  --muted: #8a948b;

  color: var(--text);
  color-scheme: dark;
}

.sky::before {
  content: "";
  position: fixed;
  inset: 0;
  z-index: -2;
  background: #060715;
}

/* Sky variants on wide screens: fade all four edges into the sky. */
.sky .stars {
  mask-image:
    linear-gradient(to bottom, transparent, #000 14%, #000 86%, transparent),
    linear-gradient(to right, transparent, #000 10%, #000 90%, transparent);
  mask-composite: intersect;
}

/* Ambient: a blurred copy of the image fills the screen behind the sharp one. */
.ambient {
  position: fixed;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: blur(40px) saturate(1.4) brightness(1.2);
  transform: scale(1.2);
}

/* Phones: everything but Column runs the image edge to edge. */
@media (max-width: 42rem) {
  .home:not(.v-column) .frame {
    margin-inline: -1rem;
  }

  /* The sides already touch the screen edge, so only fade top and bottom. */
  .sky .stars {
    mask-image: linear-gradient(to bottom, transparent, #000 14%, #000 86%, transparent);
  }
}

/* Rotated, portrait phones only: stars have no "up", so turn the picture a
   quarter turn to fill the tall screen. The frame is 10:16; the image is
   160% of its width (= the frame's height) before turning. */
@media (max-width: 42rem) and (orientation: portrait) {
  .v-rotate .frame {
    position: relative;
    aspect-ratio: 10 / 16;
    overflow: hidden;
    mask-image: linear-gradient(to bottom, transparent, #000 10%, #000 90%, transparent);
  }

  .v-rotate .stars {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 160%;
    max-width: none;
    transform: translate(-50%, -50%) rotate(90deg);
    /* The frame does the fading here; a mask on the image would turn with it. */
    mask-image: none;
  }

  /* Let the name and nav sit in the faded ends of the picture. */
  .v-rotate h1 {
    position: relative;
    margin-bottom: -4.5rem;
  }

  .v-rotate .home-nav {
    position: relative;
    margin-top: -4rem;
  }
}

.switcher {
  position: fixed;
  top: 0.5rem;
  left: 50%;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.15rem 0.6rem;
  max-width: calc(100% - 1rem);
  padding: 0.3rem 0.7rem;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.65);
  font-size: 0.72rem;
  transform: translateX(-50%);
}

.switcher a {
  color: rgba(255, 255, 255, 0.7);
  text-decoration: none;
  white-space: nowrap;
}

.switcher a[aria-current="page"] {
  color: #fff;
  font-weight: 700;
}
</style>
