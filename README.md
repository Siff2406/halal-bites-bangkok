# Halal Bites Bangkok

A responsive personal halal-dining notebook built with Node.js, Express, EJS, Bootstrap, and MySQL. Members can browse 20 real Bangkok restaurant listings collected from public guides, save places as “Want to try” or “Visited”, and keep private notes on their own list.

The working app is rendered from `views/`. The five standalone HTML design examples are in `static-prototype/`; use the Express routes below to test authentication, sessions, and database-backed features.

## Requirements

- Node.js 20 or newer
- MySQL 8 or compatible server

## Local setup

1. Copy `.env.example` to `.env` and set a unique `SESSION_SECRET` and MySQL credentials. Keep `.env` private; it is ignored by git.
2. Create the database and application user in MySQL. Use a separate account for the app rather than `root`:

   ```sql
   CREATE DATABASE halal_bites_bangkok
     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'halal_bites_app'@'127.0.0.1' IDENTIFIED BY 'choose-a-strong-password';
   GRANT ALL PRIVILEGES ON halal_bites_bangkok.* TO 'halal_bites_app'@'127.0.0.1';
   ```

3. Select `halal_bites_bangkok` in phpMyAdmin and import `schema.sql`. It creates the tables and inserts the categories and 20 restaurants.
4. Install and start the app:

   ```bash
   npm install
   npm run start:local
   ```

   Open `http://localhost:3000`. To restart automatically during development, use `npm run dev`.

## Routes and behavior

- Public: `/`, `/register`, `/login`, `/about`, `/halal-guide`
- Protected: `/restaurants`, `/restaurants/:id`, `/categories`, `/my-list`
- Register validates input on the server and in the browser. Passwords are stored as bcrypt hashes.
- Session cookies are HTTP-only and same-site; session records are stored in MySQL.
- A member’s saved restaurants and notes are always scoped to the signed-in user from the session.
- Restaurant search and category filters use prepared MySQL queries.
- Restaurant entries are real places collected from public guides (November 2026), not verified halal certification. Dish photos are illustrative, from Wikimedia Commons (see `images/CREDITS.md`). Confirm status, ingredients, and preparation with each restaurant.

## Deploy

The app is compatible with [alwaysdata's Node.js hosting](https://help.alwaysdata.com/en/docs/web-hosting/languages/nodejs/) and its hosted MariaDB/MySQL service. The provider currently lists a free personal offer with 1 GB SSD, 256 MB RAM, and 1/4 CPU; check the [current offer and terms](https://www.alwaysdata.com/en/offers/) before deployment. The free offer is resource-limited and intended for personal use.

1. Create an alwaysdata account and a Node.js site in **Web > Sites**. Select a supported Node.js version (20, 22, or 24) and use the site's assigned IP and port.
2. Upload the project files, excluding `.env`, `node_modules/`, and `data/*.sqlite`. Install dependencies in the project directory with `npm install`.
3. Create a MariaDB database and user in **Databases > MySQL**. Import `schema.sql` into that database using the provider's phpMyAdmin.
4. Configure these environment variables for the site:

   ```text
   NODE_ENV=production
   SESSION_SECRET=<a unique, long random value>
   DB_HOST=mysql-<account>.alwaysdata.net
   DB_PORT=3306
   DB_USER=<database user>
   DB_PASSWORD=<database password>
   DB_NAME=<database name>
   APP_URL=https://<account>.alwaysdata.net
   SMTP_USER=<Gmail address used to send email>
   SMTP_PASS=<Gmail app password>
   PORT=<port assigned to the site>
   ```

   Use the actual database connection details shown in **Databases > MySQL**. Do not upload `.env` or commit credentials.
5. Set the site's start command to `node /home/<account>/<project-directory>/app.js`. Verify registration, login, saving a restaurant, and persistence after restarting the site.

See the provider's [Node.js deployment guide](https://help.alwaysdata.com/en/docs/web-hosting/languages/nodejs/configuration/) and [MariaDB connection details](https://help.alwaysdata.com/en/docs/web-hosting/databases/mariadb/). Actual deployment still requires an account and database credentials from the project owner.

## Email features

- A welcome email is sent after registration, the About page contact form is stored in `contact_messages` and forwarded to `CONTACT_TO` (defaults to `SMTP_USER`), and “Forgot password?” emails a single-use link that expires after 30 minutes.
- Email is sent through SMTP with `nodemailer`. For Gmail, turn on 2-Step Verification and create an app password, then set `SMTP_USER`, `SMTP_PASS`, and `APP_URL` (see `.env.example`). Never commit these values.
- Without `SMTP_USER`/`SMTP_PASS` the app still runs; in development the emails are printed to the console instead of being sent.
- Existing databases need the `password_resets` and `contact_messages` tables: re-import `schema.sql` (it is safe to run again).
