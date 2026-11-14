const nodemailer = require("nodemailer");

const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const SMTP_PORT = Number(process.env.SMTP_PORT) || 465;

// Without SMTP settings the app still runs; emails are only printed in development.
const transporter = SMTP_USER && SMTP_PASS
  ? nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  })
  : null;

async function sendMail({ to, subject, text, replyTo }) {
  if (!transporter) {
    if (process.env.NODE_ENV !== "production") {
      console.log(`[Email not sent: SMTP is not configured]\nTo: ${to}\nSubject: ${subject}\n\n${text}\n`);
    }
    return false;
  }
  await transporter.sendMail({
    from: process.env.MAIL_FROM || `"Halal Bites Bangkok" <${SMTP_USER}>`,
    to,
    replyTo,
    subject,
    text
  });
  return true;
}

// A mail server problem must never break or slow down the page that triggered the email.
function sendMailInBackground(message) {
  sendMail(message).catch((error) => {
    console.error("Could not send email:", error.message);
  });
}

module.exports = { mailConfigured: Boolean(transporter), sendMailInBackground };
