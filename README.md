# Halal Bites Bangkok

A responsive restaurant guide built with Express, EJS, Bootstrap, and SQLite. The Home and About pages are public; restaurant listings, categories, and the halal guide require a signed-in session.

The original `index.html`, `restaurants.html`, `categories.html`, `halal-guide.html`, and `about.html` files are retained as standalone frontend/oral-test examples. The Node application renders the EJS pages in `views/`; use the routes below rather than opening the `.html` files when testing login, sessions, or database features.

## Run locally

Requirements: Node.js 20 or newer.

```bash
npm install
npm start
```

Open `http://localhost:3000`. New accounts are saved in `data/halal-bites.sqlite`; sample restaurant and category records are inserted automatically on first run.

For development with automatic restarts, run `npm run dev`.

## Account and route behavior

- Register at `/register`; sign in at `/login`; sign out with the button in the navigation.
- Registration validates input in the browser and on the server. Passwords are hashed before storage.
- Session cookies are HTTP-only, same-site, and expire after one day. Sessions are stored in the SQLite database.
- `/restaurants`, `/categories`, and `/halal-guide` require a signed-in session. `/` and `/about` are public.
- Restaurant search and category filters read from the database.

For production, set `SESSION_SECRET` to a long, random value and set `NODE_ENV=production`. Use a host with persistent disk for the SQLite database; ephemeral/serverless filesystems can lose account and session data after restart. Restaurant listings are sample project data and should not be treated as verified halal certification.
