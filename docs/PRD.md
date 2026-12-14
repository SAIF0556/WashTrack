# WashTrack — Product Requirements Document (PRD)
## Laundry Collection & Delivery Management App

---

# 1. Product Overview

A lightweight mobile/web application for laundry workers to manage customer clothing intake, delivery tracking, and payment calculation.

The app helps a laundry worker:

- Register customers
- Track clothes collected
- Automatically calculate total amount
- Track return dates
- Reuse existing customer records
- View all laundry orders in a clean list
- Open any order to view/edit details

Primary goal:
Reduce manual bookkeeping and speed up laundry entry operations.

---

# 2. Target Users

## Primary User
- Local laundry shop owner
- Laundry pickup/delivery worker
- Small dry-cleaning businesses

## User Characteristics
- Non-technical
- Needs extremely fast data entry
- Uses phone most of the time
- Wants minimal typing

---

# 3. Core Features

- Customer management
- Laundry order creation
- Auto pricing calculation
- Return date tracking
- Existing customer search
- Laundry order listing
- Order detail management

---

# 4. Functional Requirements

---

# 4.1 Customer Management

## New Customer Entry

User can create a customer with:

| Field | Type | Validation |
|---|---|---|
| Name | Text | Required, max 255 chars |
| Identification | Text | Optional, max 255 chars |
| Phone Number | String | Optional |

---

## Existing Customer Reuse

While typing customer name:

- Search existing customers in DB
- Show dropdown suggestions
- On selecting customer:
  - Auto-fill identification
  - Auto-fill phone number
  - Disable unnecessary re-entry

---

## Notes

- Customers can have multiple laundry orders
- Customer information should not duplicate unnecessarily

---

# 4.2 Laundry Entry Management

Each laundry order contains:

| Cloth Type | Price | Quantity |
|---|---|---|
| Uppers (shirts, t-shirts) | ₹10 | 0–10 |
| Lowers (jeans, trousers) | ₹10 | 0–10 |
| Bedsheets | ₹20 | 0–10 |
| Jackets | ₹20 | 0–10 |

---

## Quantity Selection

- Dropdown selector
- Range: 0 to 10
- Default value: 0

---

## Automatic Total Calculation

Formula:

Total =
(Uppers × 10)
+ (Lowers × 10)
+ (Bedsheets × 20)
+ (Jackets × 20)

Total updates instantly when dropdown changes.

---

# 4.3 Dates

## Intake Date

- Auto-filled with current date/time
- Editable if needed

---

## Return Date

- Required field
- User selectable date/time picker

---

# 4.4 Returned Status

Boolean field:

- `false` → Pending
- `true` → Returned

Can be toggled from:
- Detail screen
- List screen (optional enhancement)

---

# 5. Screens & UX

---

# 5.1 Laundry Orders List Screen

## Purpose

Main dashboard showing all active laundry entries.

---

## Layout

### Top Section
- App title
- Search bar (optional enhancement)

---

### Order List Card

Each row/card displays:

- Customer Name
- Total Cloth Count
- Total Amount
- Return Date
- Returned Status Badge

Example:

Rahul Sharma  
6 Clothes • ₹80  
Return: 12 May  
[PENDING]

---

## Floating Action Button (FAB)

Bottom-right corner:

+

Action:
- Open “New Laundry Entry” screen

---

## Row Interaction

Clicking row opens:
- Laundry Details Screen

---

# 5.2 New Laundry Entry Screen

---

## Customer Section

### Name Field
- Searchable autocomplete input
- Existing customer suggestions

### Identification Field
- Auto-filled if existing customer selected

### Phone Number Field
- Auto-filled if existing customer selected

---

## Clothes Section

### Quantity Selectors

| Item | Dropdown |
|---|---|
| Uppers | 0–10 |
| Lowers | 0–10 |
| Bedsheets | 0–10 |
| Jackets | 0–10 |

---

## Summary Section

Displays:

Total Clothes: 7  
Total Amount: ₹110

Updates live.

---

## Date Section

| Field | Type |
|---|---|
| Intake Date | Auto |
| Return Date | Date Picker |

---

## Action Buttons

| Button | Action |
|---|---|
| Save | Save entry |
| Cancel | Go back |

---

# 5.3 Laundry Detail Screen

Displays:

- Customer information
- Clothes quantities
- Amount
- Intake date
- Return date
- Returned status

Supports:
- Edit
- Mark as returned
- Delete (optional)

---

# 6. Database Design

---

# 6.1 Customers Table

```sql
CREATE TABLE customers (
    id UUID PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    identification VARCHAR(255),
    phone_number VARCHAR(20),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


# 6.2 Laundry Orders Table

CREATE TABLE laundry_orders (
    id UUID PRIMARY KEY,
    customer_id UUID REFERENCES customers(id),

    uppers_count INTEGER DEFAULT 0,
    lowers_count INTEGER DEFAULT 0,
    bedsheets_count INTEGER DEFAULT 0,
    jackets_count INTEGER DEFAULT 0,

    total_clothes INTEGER NOT NULL,
    total_amount INTEGER NOT NULL,

    intake_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    return_date TIMESTAMP NOT NULL,

    returned BOOLEAN DEFAULT FALSE,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


# 7. Relationships

Customer (1)
    |
    |----< Laundry Orders (Many)

# 8. Business Rules

---

## 8.1 Pricing Rules

The laundry pricing model is fixed and automatically calculated by the system.

| Cloth Type | Price Per Item |
|---|---|
| Uppers (shirts, t-shirts) | ₹10 |
| Lowers (jeans, trousers) | ₹10 |
| Bedsheets | ₹20 |
| Jackets | ₹20 |

---

## 8.2 Automatic Price Calculation

The system should automatically calculate the total amount whenever the user updates cloth quantities.

### Formula

```text
Total Amount =
(Uppers × 10)
+ (Lowers × 10)
+ (Bedsheets × 20)
+ (Jackets × 20) ```


## 8.3 Total Clothes Calculation

Total Clothes = Uppers + Lowers + Bedsheets + Jackets

## 8.4 Customer Rules
Duplicate Prevention

The system should avoid unnecessary duplicate customer records.

Existing Customer Detection

While entering customer name:

Search existing customers
Show suggestions in dropdown
Selecting a customer should:
Auto-fill phone number
Auto-fill identification
Reuse existing UUID

## 8.5 Laundry Order Rules
Minimum Cloth Validation

At least one cloth quantity must be greater than zero.

## 8.6 Return Date Rules
Return date is mandatory
Return date cannot be before intake date
Default intake date should be current system date/time

## 8.8 Edit Rules

Users should be able to edit:

Cloth quantities
Return date
Returned status
Customer details (optional)

System must recalculate:

Total amount
Total clothes

after every update.


## 8.10 Search Rules

The system should support searching by:

Customer name
Phone number
Identification
Return date

##8.11 Sorting Rules

Laundry list should support sorting by:

Return date
Recently added
Pending orders
Returned orders

Default sorting:

Nearest return date first

## 8.12 Data Integrity Rules
UUID Usage

Every:

Customer
Laundry order

must use UUIDs as primary identifiers.

## 8.13 Audit Rules

The system should maintain timestamps for:

Field	Purpose
created_at	Record creation time
updated_at	Last update time


## 8.14 Offline Safety Rules (Future Enhancement)

If internet is unavailable:

Entries should save locally
Sync automatically when internet returns


## 8.16 Mobile Usability Rules

The UI should be optimized for:

One-hand usage
Fast tapping
Large touch targets
Minimal typing

## 8.17 Security Rules

Basic security requirements:

Prevent invalid data submission
Validate all API requests
Sanitize user inputs
Protect database from malformed requests

## 8.18 Future Business Expansion Rules

Future versions may support:

Dynamic pricing
Per-customer discounts
Weight-based laundry pricing
Ironing services
Dry cleaning services
Multi-shop support