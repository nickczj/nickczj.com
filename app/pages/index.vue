<script setup lang="ts">
import { CV_URL, SITE_NAV } from '~/data/site-nav'

// A blank slate on purpose. Try homepage ideas under app/pages/lab/ (dev
// only, see /lab), then bring the one that sticks here. The old dashboard
// lives on at /projects/homelab.
definePageMeta({ layout: false })

// The homepage leaves Watches out; the site header still links it.
const homeNav = SITE_NAV.filter(item => item.to !== '/watches')

// The edge colour of the stars image. The homepage is always this night sky,
// whatever the site theme, so the picture fades into the page. That is also
// why it has no theme toggle; the header on every other page keeps one.
const NIGHT = '#060715'

useSeoMeta({
  title: 'nick chow — nickczj.com',
  description: 'senior software engineer in singapore. backend-leaning full-stack, homelab tinkerer, sg-finance hobbyist.',
  themeColor: NIGHT
})

// Paints the overscroll area and the browser chrome the same colour.
useHead({ htmlAttrs: { style: `background-color: ${NIGHT}` } })
</script>

<template>
  <main class="home">
    <h1>Nick Chow</h1>
    <div class="home-sky">
      <!-- Desktop shows it at 640px; phones fill the screen with it, so they
           get the full-resolution 2560px file. -->
      <img
        src="/stars.webp"
        srcset="/stars.webp 1280w, /stars-2560.webp 2560w"
        sizes="(max-width: 42rem) 160vh, (max-height: 32rem) 100vw, 640px"
        alt=""
        width="1280"
        height="800"
        fetchpriority="high"
        class="home-stars"
      >
    </div>
    <nav class="home-nav" aria-label="Primary navigation">
      <NuxtLink v-for="item in homeNav" :key="item.to" :to="item.to">{{ item.label }}</NuxtLink>
      <a :href="CV_URL" target="_blank" rel="noopener">CV</a>
    </nav>
    <p class="home-footer">
      <NuxtLink to="/sitemap">Site map</NuxtLink>
    </p>
  </main>
</template>

<style scoped>
/* Always the dark palette from app.vue, on the night sky. */
.home {
  --heading: #e8ede5;
  --text: #d6dbd4;
  --link: #d66b5d;
  --link-underline: rgba(88, 185, 194, 0.35);
  --link-hover: #d4945a;
  --link-hover-underline: rgba(212, 148, 90, 0.55);
  --muted: #8a948b;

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
  color: var(--text);
  color-scheme: dark;
}

.home::before {
  content: "";
  position: fixed;
  inset: 0;
  z-index: -2;
  background: #060715;
}

/* Desktop: the whole picture, its edges fading into the sky. */
.home-stars {
  display: block;
  width: 100%;
  height: auto;
  mask-image:
    linear-gradient(to bottom, transparent, #000 14%, #000 86%, transparent),
    linear-gradient(to right, transparent, #000 10%, #000 90%, transparent);
  mask-composite: intersect;
}

/* Matches the footer links on the other pages (.site-footer in app.vue). */
.home-footer {
  margin: 0;
  font-size: 0.85rem;
}

.home-footer a {
  color: var(--muted);
  text-decoration: none;
}

.home-footer a:hover {
  color: var(--link);
}

.home-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
  font-weight: 650;
}

/* Phones, and short landscape screens: the picture fills the screen behind
   the name and links. Each device sees a different part of it, at the full
   resolution it can show. Keep these queries in step with `sizes` above. */
@media (max-width: 42rem), (max-height: 32rem) {
  .home {
    grid-template-rows: 1fr auto auto;
    align-content: stretch;
    padding: 4.5rem 0 3rem;
  }

  .home h1 {
    align-self: start;
  }

  .home-sky {
    position: fixed;
    inset: 0;
    z-index: -1;
  }

  /* Darken the top and bottom so the name and links stay readable. */
  .home-sky::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(to bottom, rgba(6, 7, 21, 0.85), transparent 30%, transparent 62%, rgba(6, 7, 21, 0.9));
  }

  .home-stars {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 58% 50%;
    mask-image: none;
  }
}

@media (max-height: 32rem) {
  .home {
    padding: 1.5rem 0;
  }
}
</style>
