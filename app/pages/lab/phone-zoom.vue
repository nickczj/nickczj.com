<script setup lang="ts">
import { CV_URL, SITE_NAV } from '~/data/site-nav'

// Phones zoom into the 16:10 stars image instead of shrinking it to fit: the
// image never gets narrower than a minimum width, and the screen shows a
// window onto it. Desktop keeps the night stage from /lab/phone-sky.
// Tune it with the panel at the top (phone widths only). The settings live in
// the URL, e.g. ?mode=static&w=640&x=58; add &panel=0 to hide the panel.
definePageMeta({ layout: false })

useSeoMeta({ title: 'Lab: phone zoom', robots: 'noindex' })

const MODES = [
  { id: 'static', label: 'Static' },
  { id: 'swipe', label: 'Swipe' },
  { id: 'drift', label: 'Drift' },
  { id: 'fill', label: 'Fill screen' }
] as const

type Mode = typeof MODES[number]['id']

const route = useRoute()
const router = useRouter()

function clamp(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

const mode = computed<Mode>(() => MODES.find(m => m.id === route.query.mode)?.id ?? 'static')
/** CSS px the image never shrinks below on phones. 640 matches the desktop size. */
const width = computed(() => clamp(route.query.w, 640, 320, 1280))
/** How far across the image (%) the phone view centres on. */
const focus = computed(() => clamp(route.query.x, 58, 0, 100))
const showPanel = computed(() => route.query.panel !== '0')

function set(key: string, value: string) {
  router.replace({ query: { ...route.query, [key]: value } })
}

const onChange = (key: string) => (event: Event) => set(key, (event.target as HTMLInputElement | HTMLSelectElement).value)

const vars = computed(() => ({
  '--w': `${width.value}px`,
  '--x': `${focus.value}%`,
  '--xf': String(focus.value / 100)
}))

// 1280px is enough for desktop; a zoomed phone view needs the 2560px file.
const SRCSET = '/stars.webp 1280w, /stars-2560.webp 2560w'
const sizes = computed(() => mode.value === 'fill'
  ? '(max-width: 42rem) 160vh, 640px'
  : `(max-width: 42rem) ${width.value}px, 640px`)

// Swipe starts the scroller at the focus point.
const frame = ref<HTMLElement | null>(null)

function scrollToFocus() {
  const el = frame.value
  if (!el || mode.value !== 'swipe') return
  el.scrollLeft = (el.scrollWidth - el.clientWidth) * focus.value / 100
}

onMounted(scrollToFocus)
watch([mode, width, focus], () => nextTick(scrollToFocus))

const homeNav = SITE_NAV.filter(item => item.to !== '/watches')
</script>

<template>
  <main class="home" :class="`m-${mode}`" :style="vars">
    <h1>Nick Chow</h1>
    <div ref="frame" class="frame">
      <img
        src="/stars.webp"
        :srcset="SRCSET"
        :sizes="sizes"
        alt=""
        width="1280"
        height="800"
        class="stars"
      >
    </div>
    <nav class="home-nav" aria-label="Primary navigation">
      <NuxtLink v-for="item in homeNav" :key="item.to" :to="item.to">{{ item.label }}</NuxtLink>
      <a :href="CV_URL" target="_blank" rel="noopener">CV</a>
      <ThemeToggle />
    </nav>
    <p class="home-footer">
      <NuxtLink to="/sitemap">Site map</NuxtLink>
    </p>

    <form v-if="showPanel" class="panel" aria-label="Phone zoom settings" @submit.prevent>
      <label>
        <span>Mode</span>
        <select :value="mode" @change="onChange('mode')($event)">
          <option v-for="m in MODES" :key="m.id" :value="m.id">{{ m.label }}</option>
        </select>
      </label>
      <label v-if="mode !== 'fill'">
        <span>Min width {{ width }}px</span>
        <input type="range" min="375" max="1280" step="5" :value="width" @input="onChange('w')($event)">
      </label>
      <label>
        <span>Focus {{ focus }}%</span>
        <input type="range" min="0" max="100" :value="focus" @input="onChange('x')($event)">
      </label>
      <p class="panel-note">Phone widths only; desktop is the night stage.</p>
    </form>
  </main>
</template>

<style scoped>
/* Night stage, as in /lab/phone-sky: the screen takes the image's edge
   colour (#060715) and the picture fades into it. */
.home {
  --heading: #e8ede5;
  --text: #d6dbd4;
  --link: #d66b5d;
  --link-underline: rgba(88, 185, 194, 0.35);
  --link-hover: #d4945a;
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

.stars {
  display: block;
  width: 100%;
  height: auto;
  mask-image:
    linear-gradient(to bottom, transparent, #000 14%, #000 86%, transparent),
    linear-gradient(to right, transparent, #000 10%, #000 90%, transparent);
  mask-composite: intersect;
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

@media (max-width: 42rem) {
  /* Edge to edge, and as tall as the image would be at --w wide. The screen
     shows a window onto it, centred on --x. */
  .frame {
    position: relative;
    height: calc(max(100vw, var(--w)) * 0.625);
    margin-inline: -1rem;
    overflow: hidden;
    mask-image: linear-gradient(to bottom, transparent, #000 12%, #000 88%, transparent);
  }

  .stars {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: var(--x) 50%;
    mask-image: none;
  }

  /* Swipe: the full-width image scrolls sideways, starting at the focus. */
  .m-swipe .frame {
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }

  .m-swipe .frame::-webkit-scrollbar {
    display: none;
  }

  .m-swipe .stars {
    width: max(100vw, var(--w));
    max-width: none;
    height: 100%;
  }

  /* Drift: the window pans slowly from edge to edge and back. */
  .m-drift .stars {
    width: max(100vw, var(--w));
    max-width: none;
    animation: drift 80s ease-in-out infinite alternate;
    animation-delay: calc(-80s * var(--xf));
  }

  @keyframes drift {
    from { transform: translateX(0); }
    to { transform: translateX(calc(100vw - max(100vw, var(--w)))); }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-drift .stars {
      width: 100%;
      animation: none;
    }
  }

  /* Fill screen: the picture covers the whole screen behind the text. */
  /* Name at the top, links at the bottom, picture in between. */
  .m-fill {
    grid-template-rows: 1fr auto auto;
    align-content: stretch;
    padding: 4.5rem 0 3rem;
  }

  .m-fill h1 {
    align-self: start;
  }

  .m-fill .frame {
    position: fixed;
    inset: 0;
    z-index: -1;
    height: auto;
    margin: 0;
    mask-image: none;
  }

  /* Darken the top and bottom so the name and links stay readable. */
  .m-fill .frame::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(to bottom, rgba(6, 7, 21, 0.85), transparent 30%, transparent 62%, rgba(6, 7, 21, 0.9));
  }
}

.panel {
  position: fixed;
  top: 0.5rem;
  left: 50%;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.3rem 0.9rem;
  width: max-content;
  max-width: calc(100% - 1rem);
  box-sizing: border-box;
  padding: 0.45rem 0.8rem;
  border-radius: 0.8rem;
  background: rgba(0, 0, 0, 0.72);
  color: rgba(255, 255, 255, 0.85);
  font-size: 0.72rem;
  transform: translateX(-50%);
}

.panel label {
  display: grid;
  gap: 0.15rem;
}

.panel input[type="range"] {
  width: 8.5rem;
}

.panel-note {
  flex-basis: 100%;
  margin: 0;
  color: rgba(255, 255, 255, 0.5);
  text-align: center;
}

@media (min-width: 42.0625rem) {
  .panel label {
    opacity: 0.45;
  }
}
</style>
