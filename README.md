<div align="center">

# 🎟️ SeatSync

**Full-stack event ticketing with interactive seat selection, QR-code tickets, and an admin dashboard.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-seat--sync--five.vercel.app-6366F1?style=for-the-badge&logo=vercel&logoColor=white)](https://seat-sync-five.vercel.app/)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)

[Live Demo](https://seat-sync-five.vercel.app/) · [Try `/demo`](https://seat-sync-five.vercel.app/demo) · [Screenshots](#screenshots) · [Features](#features) · [Architecture](#architecture) · [Getting Started](#getting-started)

</div>

> **Try it instantly:** the [`/demo`](https://seat-sync-five.vercel.app/demo) route is a public walkthrough that reuses the real seat grid with sample seats, updates the total live, and lets you simulate and reset a booking — no account required and zero calls to live inventory APIs.

---

## Screenshots

> Captured from the live deployment at [seat-sync-five.vercel.app](https://seat-sync-five.vercel.app/).

### Home

|                    Light                     |                       Dark                        |
| :------------------------------------------: | :-----------------------------------------------: |
| ![Home page, light mode](docs/screenshots/home.png) | ![Home page, dark mode](docs/screenshots/home-dark.png) |

### Browse Events

Search, category facets, and date filters over every published event.

![Events listing page](docs/screenshots/events.png)

### Interactive Seat Selection

Live seat map with front / back / balcony tiers, zoom controls, and real-time
availability — available, selected, on hold, and booked.

![Event detail page with the interactive seat map](docs/screenshots/seat-selection.png)

### Authentication

Email and password, Google OAuth, or GitHub — with the product's own seat map as the brand panel.

![Sign in page](docs/screenshots/auth.png)

---

---

## Features

### 🎫 User Features

* Interactive seat selection system
* Real-time seat availability
* Secure user authentication
* Google OAuth login
* Responsive booking experience
* Ticket confirmation and management
* Light and dark mode support

### 🛠️ Admin Features

* Event creation and management
* Ticket sales monitoring
* Booking analytics dashboard
* User management
* Ticket generation and validation
* Revenue tracking and insights

### 🚀 Platform Features

* Modern glassmorphism UI
* Responsive across all devices
* Fast loading and optimized performance
* Serverless architecture
* Scalable and secure infrastructure

---

---

## Architecture

```mermaid
flowchart LR
    U["User / Admin Browser"] --> FE["React + TypeScript SPA"]
    FE --> API["Node.js / Vercel API Functions"]
    API --> AUTH["JWT & Google OAuth"]
    API --> DB["MongoDB (Events, Seats, Bookings)"]
    API --> QR["QR-Code Ticket Generator"]
```

<details>
<summary><b>Tech stack breakdown</b></summary>

### Frontend

* React.js
* Vite
* TypeScript
* Tailwind CSS
* Radix UI
* Framer Motion

### Backend

* Node.js
* Vercel Serverless Functions

### Database

* MongoDB
* Mongoose

### Authentication

* JWT (JSON Web Tokens)
* Google OAuth

### Deployment

* Vercel

---

</details>

<details>
<summary><b>Getting started & environment setup</b></summary>

### Clone the Repository

```bash
git clone https://github.com/himanshudev28/seat-sync.git
```

### Navigate to Project

```bash
cd seat-sync
```

### Install Dependencies

```bash
npm install
```

### Configure Environment Variables

Create a `.env` file in the root directory:

```env
MONGODB_URI=your_mongodb_uri
JWT_SECRET=your_jwt_secret
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
APP_URL=http://localhost:8080
ALLOWED_ORIGIN=http://localhost:8080
GROQ_API_KEY=your_groq_key   # optional — admin AI description generation
```

`APP_URL` must match the dev server port (8080, set in `vite.config.ts`) and, in
production, your deployed origin — it is what builds the Google OAuth redirect URI.

### Configure Google OAuth

In [Google Cloud Console](https://console.cloud.google.com/apis/credentials) →
Credentials → OAuth 2.0 Client ID (Web application):

**Authorized JavaScript origins**

```
http://localhost:8080
https://your-domain.vercel.app
```

**Authorized redirect URIs**

```
http://localhost:8080/api/auth/google/callback
https://your-domain.vercel.app/api/auth/google/callback
```

The redirect URI must match `${APP_URL}/api/auth/google/callback` exactly — no
trailing slash — or Google returns `redirect_uri_mismatch`.

### Run Development Server

```bash
npm run dev
```

### Build for Production

```bash
npm run build
```

---

### Search and sharing

Each public page has its own title, description, canonical URL and social card (`shared/seo.ts`). The build writes static heads for `/`, `/events` and `/demo`; `api/seo.ts` adds them for `/events/:id` and serves `/sitemap.xml`. A new route in `src/App.tsx` needs a matching rewrite in `vercel.json` (a test checks this), or it returns a 404 on a direct visit.

### Sample events

`server/sampleEvents.json` holds 16 fictional events and movies dated 2027 to 2028, marked `is_sample`. The local seed includes them. For a deployed database use `bash docs/live-db/4-sample-events.sh` (dry run by default; `--apply` backs up first; `--undo` removes them).

</details>

<details>
<summary><b>Security features, highlights & roadmap</b></summary>

### Security Features
* JWT-based authentication
* Secure Google OAuth integration
* Protected API routes
* Environment variable management
* Server-side validation

---

### Key Highlights
* SaaS-based ticketing platform
* Interactive seat reservation system
* Real-time event booking workflow
* Scalable serverless architecture
* Secure authentication and authorization
* Modern UI/UX with responsive design

---

### Future Enhancements
* Online payment gateway integration
* QR code-based ticket verification
* Email notifications
* Event recommendations using AI
* Multi-organizer support
* Advanced analytics and reporting
* Mobile application support

---

</details>

---

<div align="center">

Built by **[Himanshu Singh](https://github.com/himanshudev28)** · [Live Demo](https://seat-sync-five.vercel.app/)

</div>
