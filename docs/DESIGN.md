# Design system and screens

The approved direction is in the "Kosh – Design Direction v1" canvas. The code implements it in `web/src/styles.css`.

## Principles

- Calm and legible: data first, little decoration.
- Owner-first: every screen with personal data says who can see it.
- Never colour alone: every status pairs colour with an icon and a word.
- One accent for actions (blue), orange for attention, red only for destructive actions and critical alerts.

## Tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--ground` | #F6F7F9 | #0B1220 | Page background |
| `--surface` | #FFFFFF | #111A2B | Cards, sidebar |
| `--ink` | #0F172A | #E6EAF2 | Text |
| `--muted` | #475569 | #A3AEC2 | Secondary text (passes 4.5:1) |
| `--line` | #E2E8F0 | #22304A | Borders, dividers |
| `--action` | #1D4ED8 | #6E9BFF | Buttons, links, active nav |
| `--good` | #0F766E | #4FD1C1 | Healthy, on |
| `--attention` | #B45309 | #F5A65B | Needs attention, off where it matters |
| `--critical` | #B91C1C | #F87171 | Destructive actions, critical alerts |

Type: Space Grotesk 600 for headings (30, 18), Inter for everything else (15 body, 13 labels, 12 captions), tabular numbers for figures. Hindi falls back to Noto Sans Devanagari.

Spacing: 4, 8, 12, 16, 24, 32, 48. Radius: 10 controls, 12 rows, 16 cards. Minimum touch target: 44 px.

## Components

Buttons (primary, default, danger, small, link), status chips, switches built on real checkboxes with `role="switch"`, inputs with labels and error text, banners (info, attention, critical, neutral), alert items, cards, row lists, tables in horizontal-scroll boxes, tabs, native `<dialog>` confirmations, toast messages in a live region.

## Screens built (12)

| Screen | Route |
| --- | --- |
| Sign in | `/signin` |
| Create account | `/signup` |
| Two-step code | `/verify` |
| Overview | `/` |
| Add device | `/devices/add` |
| Device detail: Health, Security (Windows), Apps, Usage, What it shares, Who viewed it | `/devices/:id` |
| Alerts (open and closed) | `/alerts` |
| Accounts | `/accounts` |
| Privacy center | `/privacy` |
| Settings: profile, two-step, password, sessions | `/settings` |
| Privacy notice (public) | `/privacy-notice` |
| Not found | any other path |

Agent screens: Android has code entry, consent and status screens plus the ongoing notification. Windows uses command-line prompts until the tray app exists.

## Responsive behaviour

At 840 px and wider the sidebar is fixed on the left. Below that, navigation moves to a bottom tab bar (Devices, Alerts, Accounts, Privacy, Settings) and content gets bottom padding. Wide tables scroll inside their card; the page itself never scrolls sideways (checked at 390 px in the E2E test).

## Accessibility

Visible focus rings, labelled controls, `aria-current` on navigation, ARIA tabs, live regions for status and errors, descriptive labels for progress bars and charts, screen-reader text giving alert severity, and `prefers-reduced-motion` respected.
