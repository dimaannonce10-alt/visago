# Visago Admin Serverless Backend (Cloudflare Worker)

This free serverless Worker powers the live online `/admin/` panel for Visago:
- Password-protected admin login (HMAC-SHA256 tokens)
- Server-side **Job Offer Link Scraper** (bypasses browser CORS, parses JSON-LD `JobPosting`, OpenGraph, HTML, and JS-SPA fallback)
- 4-Language Auto-Translator (**AR / FR / EN / ES**)
- Direct GitHub Repository CMS (saves posts, scholarships, site settings, and uploaded images straight to your GitHub Pages repo!)

---

## Option A — Deploy via Terminal (2 minutes)

1. **Create a GitHub Personal Access Token (Fine-Grained)**:
   - Go to **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
   - Select **Only select repositories → `visago`**
   - Under **Repository permissions**, set **Contents → Read and write**
   - Copy the token (`github_pat_...`).

2. **Deploy the Worker to Cloudflare (Free Tier — 100k req/day)**:
   ```bash
   cd worker
   npx wrangler login
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler deploy
   ```

3. **Connect `/admin/` to your Worker**:
   - Copy the Worker URL printed by Wrangler (e.g. `https://visago-admin-api.<your-subdomain>.workers.dev`).
   - Open your live Visago Admin Panel: `https://dimaannonce10-alt.github.io/visago/admin/`
   - Paste your Worker URL + Admin Password and sign in!
   - Optional: Save the Worker URL inside **Site Control → Admin API URL** so you never have to type it again on any phone or browser.

---

## Option B — Deploy via Cloudflare Dashboard (No CLI needed)

1. Sign in to [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages → Create → Create Worker** (name it `visago-admin-api`).
2. Click **Edit Code**, paste the full contents of `worker/src/index.js`, and click **Deploy**.
3. Go to **Settings → Variables and Secrets** and add:
   - **Plaintext variables**:
     - `GITHUB_OWNER` = `dimaannonce10-alt`
     - `GITHUB_REPO` = `visago`
     - `GITHUB_BRANCH` = `main`
     - `ALLOWED_ORIGINS` = `https://dimaannonce10-alt.github.io`
   - **Encrypted Secrets**:
     - `ADMIN_PASSWORD` = *(your chosen strong password)*
     - `GITHUB_TOKEN` = *(your fine-grained GitHub token with Contents Read & Write)*
4. Open `https://dimaannonce10-alt.github.io/visago/admin/`, paste your Worker URL & password, and start publishing!
