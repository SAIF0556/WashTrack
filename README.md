<p align="center">
  <img src="docs/media/washtrack-banner.png" alt="WashTrack Banner" width="100%" />
</p>

# WashTrack

**Track every wash. Deliver on time.**

An offline-first React Native & Expo application for laundry shops and pickup/delivery workers—combining local SQLite persistence, automatic Supabase cloud sync, Google SSO, business tracking (Calendar, Hisab, Expenses, Analytics), and an optional shop-front QR customer intake flow.

## App Preview

<p align="center">
  <img src="docs/media/washtrack-screens.png" alt="WashTrack Mobile Screens" width="100%" />
</p>

## Optional Shop-Front QR Intake

<p align="center">
  <img src="docs/media/washtrack-qr-flow.png" alt="WashTrack QR Self-Intake Flow" width="100%" />
</p>

## Features

- **Orders Dashboard (`Orders`)**: Searchable order queue sorted by nearest return date, status filters (`All` / `Pending` / `Returned`), payment due indicators, cloud sync status pill, and quick `+` intake FAB.
- **Schedule Calendar (`Calendar`)**: Monthly grid with color-coded indicators for pending returns vs. completed days and a tap-to-view daily return agenda.
- **Customer Hisab (`Hisab`)**: Track customer balances (`To Collect` vs. `Collected`), filter by `Unpaid` / `Settled`, and record full or partial payments.
- **Shop Expenses (`Expenses`)**: Log and categorize daily operational costs (`Supplies`, `Utilities`, `Transport`, `Staff`, `Other`).
- **Business Analytics (`Analytics`)**: Period-filtered (`7 Days`, `Month`, `All Time`) KPIs for Revenue, Expenses, Net Profit, collection rate, and garment category breakdown.
- **Offline-First + Cloud Sync**: Every write saves immediately to local SQLite (`washtrack.db`) and queues in `sync_outbox`; when internet connectivity returns, pending updates push idempotently to Supabase and pull remote changes.
- **Google SSO + Optional Local Mode**: Sign in via Google OAuth PKCE (`washtrack://auth/callback`) with `expo-secure-store` session persistence, or use offline local mode first and connect Google later.
- **Optional Shop-Front QR Intake**: Enable QR self-intake in **Shop, Sync & QR**, customize garment rates, share/print your shop-specific QR code, receive notifications for new customer submissions, and **Approve / Adjust / Reject** orders whenever you're free.

## Tech Stack

- **Framework**: [React Native](https://reactnative.dev/) (`0.81.5`) & [Expo](https://expo.dev/) (`~54.0.33`)
- **Navigation**: `@react-navigation/native`, `@react-navigation/native-stack`, `@react-navigation/bottom-tabs`
- **Local Storage**: `expo-sqlite` (WAL mode + `sync_outbox`)
- **Backend & Auth**: [Supabase](https://supabase.com/) (`@supabase/supabase-js`, Postgres + RLS + Realtime + Google OAuth)
- **QR & Notifications**: `react-native-qrcode-svg`, `expo-notifications`, `expo-auth-session`, `expo-web-browser`, `expo-secure-store`, `@react-native-community/netinfo`

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or newer recommended)
- [Expo Go](https://expo.dev/go) on iOS/Android, or an Android Emulator / iOS Simulator
- A [Supabase](https://supabase.com/) project (optional—app also runs in offline local mode without `.env`)

### Installation

```bash
git clone https://github.com/SAIF0556/WashTrack.git
cd WashTrack
npm install
```

### Environment Setup

Copy `.env.example` to `.env` (`.env` is gitignored) and add your Supabase project URL and publishable/anon key:

```bash
cp .env.example .env
```

Apply the SQL migrations in `supabase/migrations/` to your Supabase project, and enable **Google** under **Authentication → Providers** in the Supabase Dashboard with redirect URL `washtrack://auth/callback`.

### Running the App

```bash
# Start the Expo development server
npm start

# Launch directly on a platform
npm run android
npm run ios
npm run web
```

### Running Tests

The data layer (local SQLite, sync outbox, pull, payment ledger) has a dependency-free test suite that uses Node's built-in test runner and `node:sqlite` (Node 22.13 or newer):

```bash
npm test
```

## Project Structure

```text
WashTrack/
├── App.js                              # DB init, AuthProvider & web /drop/:shopCode routing
├── app.json                            # Expo configuration & deep link scheme
├── index.js                            # Root component registration
├── .env.example                        # Safe environment variable template
├── supabase/
│   └── migrations/                     # Postgres schema, RLS policies & public QR RPCs
├── docs/
│   └── PRD.md                          # Product Requirements Document & roadmap
└── src/
    ├── theme.js                        # Shared colors, typography, and shadows
    ├── lib/
    │   └── supabase.js                 # Supabase client + SecureStore adapter
    ├── context/
    │   └── AuthContext.js              # Google SSO, NetInfo sync & QR realtime notifications
    ├── services/
    │   └── sync.js                     # Offline outbox flush, incremental pull & QR approvals
    ├── components/                     # Badge, Button, Card, Input
    ├── database/
    │   ├── db.js                       # SQLite tables & schema migrations
    │   └── queries.js                  # Local CRUD + outbox enqueueing + analytics/hisab queries
    ├── navigation/
    │   └── AppNavigator.js             # Auth gate, 5-tab bar & stack routes
    └── screens/
        ├── LoginScreen.js              # Google SSO & offline mode entry
        ├── DashboardScreen.js          # Orders list, search, filters, sync & QR banner
        ├── CalendarScreen.js           # Monthly schedule grid & daily return agenda
        ├── HisabScreen.js              # Customer balances & payment settlement
        ├── ExpensesScreen.js           # Categorized shop expense tracker
        ├── AnalyticsScreen.js          # Revenue, expenses, profit & garment mix
        ├── NewOrderScreen.js           # Customer autocomplete, dynamic rates & order entry
        ├── OrderDetailScreen.js        # Status toggle, payment settlement & delete
        ├── ShopSettingsScreen.js       # Account sync, custom rate card & shop-front QR
        ├── DropoffApprovalsScreen.js   # Review, adjust & approve QR drop-offs
        └── PublicDropoffScreen.js      # Zero-install web form for customers scanning shop QR
```

## License

This project is licensed under the [MIT License](LICENSE).
