# HackNova 2026 — Hackathon Landing Page

A single-page, dark-themed landing page for a fictional 48-hour hackathon. Built with plain HTML, CSS and JavaScript (no framework, no build step), with GSAP scroll animations, Lenis smooth scrolling, and a performance-aware animation system that adapts to the visitor's device.

**Live demo:** [hackathonwebsite-rust.vercel.app](https://hackathonwebsite-rust.vercel.app/)

![HackNova hero section](assets/preview-hero.png)

![HTML5](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6+-F7DF1E?logo=javascript&logoColor=black)
![GSAP](https://img.shields.io/badge/GSAP-3.12-88CE02?logo=greensock&logoColor=black)

## Sections

| Section | What it has |
|---|---|
| **Hero** | Animated headline, live countdown to the event, count-up stats, 3D CSS orbit globe |
| **About** | Three feature cards and an animated SVG "innovation ecosystem" diagram (Ideate → Collaborate → Build → Launch) |
| **Themes** | Six problem-track cards (AI, Web & App, Blockchain, Sustainability, HealthTech, Open Innovation) |
| **Timeline** | Six-stage schedule with a scroll-driven progress line |
| **Prizes** | Podium-style top-3 layout plus four special category awards |
| **FAQ** | Accessible accordion, one answer open at a time |
| **Contact** | Team registration form with inline validation, loading state and confetti on success |

## Screenshots

| Themes | Prizes |
|---|---|
| ![Themes section](assets/preview-themes.png) | ![Prizes section](assets/preview-prizes.png) |

![Registration section](assets/preview-register.png)

## Features

**Interaction and motion**
- Preloader, top scroll-progress bar, floating back-to-top button
- Custom glow cursor (fine-pointer devices only; the system cursor is restored on touch)
- Canvas particle background
- Button ripple effect and staggered scroll reveals via GSAP ScrollTrigger
- Smooth scrolling with Lenis, synced to the GSAP ticker

**Performance**
- Device capability scoring (CPU cores, memory, screen width, touch) sorts visitors into low / mid / high tiers; heavy effects are reduced or skipped on weaker devices
- Particle canvas is skipped on low-end devices
- One shared scroll dispatcher and `requestAnimationFrame` throttling instead of many separate listeners
- Animations pause when the tab is hidden or the hero is off-screen
- `will-change` is applied only right before an animation and removed afterwards
- Each init function is wrapped in a `try/catch`, so one failing feature doesn't break the page

**Accessibility**
- Skip-to-content link, semantic landmarks, ARIA labels, `aria-live` regions for form errors
- Keyboard-operable accordion and theme cards
- Full `prefers-reduced-motion` support (GSAP animations are skipped, CSS animations are minimised)

**SEO**
- Meta description and keywords, canonical URL, Open Graph and Twitter Card tags

## Tech Stack

| Purpose | Tool |
|---|---|
| Structure, styling, logic | HTML5, CSS3 (custom properties), vanilla JavaScript |
| Animation | [GSAP](https://gsap.com) 3.12.5 with ScrollTrigger and ScrollToPlugin |
| Smooth scroll | [Lenis](https://lenis.darkroom.engineering) 1.1.14 |
| Icons | [Remix Icon](https://remixicon.com) 4.2.0 |
| Fonts | Space Grotesk and Inter (Google Fonts) |

All libraries load from CDNs, so there is nothing to install, but you need an internet connection to see it as designed.

## Project Structure

```
.
├── index.html   # Markup, SEO meta tags, all page sections
├── style.css    # Design tokens (CSS variables), layout, animations, responsive rules
├── script.js    # Init functions: preloader, Lenis, cursor, particles, countdown, FAQ, form, etc.
├── assets/      # README screenshots
└── README.md
```

## Getting Started

```bash
git clone https://github.com/your-username/hacknova.git
cd hacknova
```

Then open `index.html` in your browser. For a local server with live reload:

```bash
npx serve .
# or
python3 -m http.server 8000
```

## Customising

Everything is hard-coded for the demo event, so update these before reusing the page:

- **Countdown date:** the `TARGET` constant in `initCountdown()` in `script.js`. It is currently set to `2026-05-02T09:00:00`, so the timer shows `00:00:00:00` once that date passes.
- **Event details:** dates, prizes, FAQ answers, venue, and stats in `index.html`. The timeline dates also appear in `datetime` attributes.
- **Contact info and links:** the email, phone number, and venue are placeholders, and all social links point to `#`.
- **SEO tags:** the canonical URL, `og:url` and `og:image` point to `hacknova.io`; replace them with your real domain and image.
- **Theme colours and fonts:** the CSS variables at the top of `style.css` (`--violet`, `--cyan`, `--bg`, and so on).

## Known Limitations

- **The registration form is front-end only.** It validates input and plays a success animation, but it does not send data anywhere. To make it work, connect it to a backend or a form service (Formspree, Google Forms, Netlify Forms, etc.).
- The page is dark-theme only.
- The event, organisers, prizes, and contact details are sample content, not a real event.

## Deployment

The live demo is hosted on Vercel. It is a static site, so any static host works:

- **GitHub Pages:** repo Settings → Pages → deploy from the `main` branch
- **Netlify / Vercel:** import the repo; no build command and no output directory needed

## Roadmap

- [ ] Connect the registration form to a real backend
- [ ] Dark / light theme toggle
- [ ] Interactive hackathon idea generator
- [ ] AI chatbot for FAQs
- [ ] Analytics integration

## Contributing

Issues and pull requests are welcome. Fork the repo, create a branch, and open a PR describing your change.

## License

Released under the [MIT License](LICENSE).