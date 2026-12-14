# WashTrack

An offline-first React Native & Expo mobile application for laundry shops and pickup/delivery workers to manage customer intake, garment counts, automatic pricing, and return tracking.

## Features

- **Orders Dashboard**: View laundry orders sorted by nearest return date with total item counts, amounts, and `PENDING` / `RETURNED` status badges.
- **Fast Order Intake**: Quick `+` / `-` quantity selectors (0–10 per category) with live total clothes and price calculation:
  - Uppers (shirts / t-shirts): ₹10
  - Lowers (jeans / trousers): ₹10
  - Bedsheets: ₹20
  - Jackets: ₹20
- **Customer Autocomplete & Reuse**: Search existing customers as you type and auto-fill identification (e.g., room number) and phone number without duplicating customer records.
- **Return Date Tracking**: Built-in date picker defaulting to 2 days from intake.
- **Order Details & Status Toggle**: Inspect customer info, itemized garment breakdown, intake/return dates, and toggle order status between `PENDING` and `RETURNED`.
- **Offline-First Local Storage**: Persists all customers and orders locally on-device using `expo-sqlite` (`washtrack.db`).

## Tech Stack

- **Framework**: [React Native](https://reactnative.dev/) (`0.81.5`) & [Expo](https://expo.dev/) (`~54.0.33`)
- **Navigation**: [React Navigation](https://reactnavigation.org/) (`@react-navigation/native`, `@react-navigation/native-stack`)
- **Database**: [Expo SQLite](https://docs.expo.dev/versions/latest/sdk/sqlite/) (`expo-sqlite`)
- **UI & Icons**: `@expo/vector-icons`, `@react-native-community/datetimepicker`, `react-native-safe-area-context`

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or newer recommended)
- [Expo Go](https://expo.dev/go) on iOS/Android, or an Android Emulator / iOS Simulator

### Installation

```bash
git clone https://github.com/SAIF0556/WashTrack.git
cd WashTrack
npm install
```

### Running the App

```bash
# Start the Expo development server
npm start

# Launch directly on a platform
npm run android
npm run ios
npm run web
```

## Project Structure

```text
WashTrack/
├── App.js                        # App entry point and SQLite initialization
├── app.json                      # Expo configuration
├── index.js                      # Root component registration
├── docs/
│   └── PRD.md                    # Product Requirements Document & roadmap
└── src/
    ├── theme.js                  # Shared colors, typography, and shadows
    ├── components/
    │   ├── Badge.js              # Status badge component
    │   ├── Button.js             # Reusable button component
    │   ├── Card.js               # Pressable/static card container
    │   └── Input.js              # Labeled text input component
    ├── database/
    │   ├── db.js                 # SQLite connection and table setup
    │   └── queries.js            # Customer and order CRUD queries
    ├── navigation/
    │   └── AppNavigator.js       # Native stack navigation setup
    └── screens/
        ├── DashboardScreen.js    # Main orders list & FAB
        ├── NewOrderScreen.js     # Customer search, cloth counters, and order creation
        └── OrderDetailScreen.js  # Order summary and status toggle
```

## Database Schema

- **`customers`**: `id` (UUID), `name`, `identification`, `phone_number`, `created_at`
- **`laundry_orders`**: `id` (UUID), `customer_id`, `uppers_count`, `lowers_count`, `bedsheets_count`, `jackets_count`, `total_clothes`, `total_amount`, `intake_date`, `return_date`, `returned`, `created_at`

## Documentation

See [docs/PRD.md](docs/PRD.md) for the full Product Requirements Document and planned enhancements.

## License

This project is licensed under the [MIT License](LICENSE).
